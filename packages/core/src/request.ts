/**
 * A request by account and period: "every confidential transfer of token T
 * that account A sent or received between two moments". A warrant names at
 * most MAX_ITEMS transfers, so a request is one or more warrants (its parts),
 * bound together by one statement:
 *
 *   WARRANT REQUEST BY ACCOUNT AND PERIOD V1
 *   contract C...
 *   token C...
 *   account G...
 *   from 2026-12-20T00:00:00Z
 *   until 2026-12-27T00:00:00Z          (not included)
 *   ledgers 100 to 200                  (the range the authority read)
 *   whole period read yes               (or no)
 *   transfers 9
 *   parts 2
 *   part 1 <scope_hash of its warrant, hex>
 *   part 2 <scope_hash of its warrant, hex>
 *   END OF REQUEST
 *
 * Where it is bound: the same statement is the end of the order text of every
 * part. The contract keeps the salted commitment of that text in
 * legal_basis_hash (orders.ts) and the hash of the part's transfers in
 * scope_hash, which the statement lists. So the statement cannot be changed
 * after the warrants are open, a guardian reads it sealed with the order, and
 * after the notice date the published text and salt show it to anyone. No
 * contract change.
 *
 * The statement is the authority's word. compareRequest holds it against what
 * the network shows; "complete" is relative to that, for one token and one
 * account.
 */

import { MAX_ITEMS } from "./wire.js";

export const REQUEST_HEADER = "WARRANT REQUEST BY ACCOUNT AND PERIOD";
const VERSION = " V1";
const END = "END OF REQUEST";

export interface RequestStatement {
  /** The Warrant instance and the confidential token. */
  contract: string;
  token: string;
  /** The account asked about (G..., or C... for a contract). */
  account: string;
  /** The period in unix seconds, by ledger close time: from included, to not included. */
  from: number;
  to: number;
  /** The ledgers the authority read, both included. */
  firstLedger: number;
  lastLedger: number;
  /** Whether that range is the whole period, as the authority says. */
  wholePeriod: boolean;
  transfers: number;
  /** scope_hash (hex) of each part's warrant, in order. */
  parts: string[];
}

export const utcText = (t: number): string => new Date(t * 1000).toISOString().replace(".000Z", "Z");

export function renderStatement(s: RequestStatement): string {
  const need = (ok: boolean, what: string) => {
    if (!ok) throw new Error(`request statement: ${what}`);
  };
  const whole = (n: number) => Number.isSafeInteger(n) && n >= 0;
  need(/^C[A-Z2-7]{55}$/.test(s.contract) && /^C[A-Z2-7]{55}$/.test(s.token), "the contract and the token are C... addresses");
  need(/^[GC][A-Z2-7]{55}$/.test(s.account), "the account is a G... or C... address");
  need(whole(s.from) && whole(s.to) && s.from < s.to, "the period ends after it starts");
  need(whole(s.firstLedger) && whole(s.lastLedger) && s.firstLedger <= s.lastLedger, "the ledger range is not a range");
  need(whole(s.transfers) && s.transfers > 0 && s.parts.length === Math.ceil(s.transfers / MAX_ITEMS), `${s.transfers} transfers are not ${s.parts.length} part(s) of at most ${MAX_ITEMS}`);
  need(s.parts.every((p) => /^[0-9a-f]{64}$/.test(p)) && new Set(s.parts).size === s.parts.length, "each part has its own scope hash");
  return [
    `${REQUEST_HEADER}${VERSION}`,
    `contract ${s.contract}`,
    `token ${s.token}`,
    `account ${s.account}`,
    `from ${utcText(s.from)}`,
    `until ${utcText(s.to)}`,
    `ledgers ${s.firstLedger} to ${s.lastLedger}`,
    `whole period read ${s.wholePeriod ? "yes" : "no"}`,
    `transfers ${s.transfers}`,
    `parts ${s.parts.length}`,
    ...s.parts.map((p, i) => `part ${i + 1} ${p}`),
    END,
  ].join("\n");
}

/** The statement a text is, in its one spelling: a text that renderStatement would not write is refused. */
export function parseStatement(text: string): RequestStatement {
  const lines = text.split("\n");
  const value = (i: number, name: string): string => (lines[i]?.startsWith(`${name} `) ? lines[i]!.slice(name.length + 1) : "");
  const [first, last] = value(6, "ledgers").split(" to ");
  const s: RequestStatement = {
    contract: value(1, "contract"),
    token: value(2, "token"),
    account: value(3, "account"),
    from: Date.parse(value(4, "from")) / 1000,
    to: Date.parse(value(5, "until")) / 1000,
    firstLedger: Number(first),
    lastLedger: Number(last ?? "x"),
    wholePeriod: value(7, "whole period read") === "yes",
    transfers: Number(value(8, "transfers")),
    parts: lines.slice(10, -1).map((l) => l.split(" ")[2] ?? ""),
  };
  // Every line is compared, so nothing in the text is left unread.
  if (renderStatement(s) !== text) throw new Error("request statement: not in the form this version writes");
  return s;
}

/** The statement an order text carries at its end; null for an order without one. A damaged or repeated one is an error. */
export function statementIn(orderText: string): { statement: RequestStatement; text: string } | null {
  const at = orderText.indexOf(REQUEST_HEADER);
  if (at < 0) return null;
  if (at > 0 && orderText[at - 1] !== "\n") throw new Error("request statement: it does not start on a line of its own");
  const text = orderText.slice(at);
  return { statement: parseStatement(text), text };
}

/** The order text of every part: the court's own text, then the statement. */
export function withStatement(orderText: string, s: RequestStatement): string {
  if (orderText.includes(REQUEST_HEADER)) throw new Error("the order text already carries a request statement");
  return `${orderText.trimEnd()}\n\n${renderStatement(s)}`;
}

/** The parts of a request: the transfers in their order, MAX_ITEMS at a time. */
export function splitRequest<T>(transfers: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < transfers.length; i += MAX_ITEMS) out.push(transfers.slice(i, i + MAX_ITEMS));
  return out;
}

// ---------------------------------------------------------------- against the network

/** One confidential transfer the network shows, with the account as sender or receiver. */
export interface ReadTransfer {
  txHash: string;
  eventIndex: number;
  ledger: number;
  /** Close time of its ledger, unix seconds. */
  closedAt: number;
  from: string;
  to: string;
  /** R_e, hex. */
  rE: string;
}

/** What one source shows for an account and a period, and how far it could look. Plain JSON. */
export interface RequestRead {
  /** rpc: transfer events; history: the SDF's history archives, which know transactions and not event indices. */
  source: "rpc" | "history";
  /** The ledgers read, both included (lastLedger < firstLedger: none). */
  firstLedger: number;
  lastLedger: number;
  /** firstLedger is the period's first ledger; lastLedger is its last one. */
  startKnown: boolean;
  endKnown: boolean;
  /** In chain order. */
  transfers: ReadTransfer[];
  /** Transactions in which a spender moved the account's allowance (confidential_transfer_from), or paid it from one: a warrant cannot open them. */
  bySpender: string[];
  /** Transactions that may hold a transfer this source cannot see (history archives only: a call through another contract). */
  undecided: string[];
}

/** A transfer a part names; party: null when its event could not be read. */
export interface NamedTransfer {
  txHash: string;
  eventIndex: number;
  party: { from: string; to: string; ledger: number } | null;
}

export interface RequestFindings {
  /**
   * complete: the parts name exactly what the network shows, over the whole period. wrong: something is certainly
   * extra, missing, repeated or miscounted. cannot-tell: neither could be established.
   */
  verdict: "complete" | "wrong" | "cannot-tell";
  /** Named, and the account is neither its sender nor its receiver. */
  foreign: { part: number; key: string }[];
  /** Named, of the account, and outside the period. */
  outside: { part: number; key: string }[];
  /** Named, and not judged: not readable, or outside what could be read. */
  unread: { part: number; key: string }[];
  /** Named more than once. */
  duplicated: { key: string; parts: number[] }[];
  /** On the network and in no part (only when every part is known). */
  missing: { key: string; ledger: number }[];
  /** The statement's count against the parts' (only when every part is known). */
  count: { stated: number; named: number } | null;
  /** It says that the whole period was read, and its ledgers are not the period's (only when both ends are known). */
  range: { stated: [number, number]; period: [number, number] } | null;
  /** Parts whose transfers are not known. */
  sealed: number[];
}

export const transferKey = (t: { txHash: string; eventIndex: number }): string => `${t.txHash}#${t.eventIndex}`;

/** Holds the parts of a request (null: a part whose transfers are not known) against what the network shows (null: nothing was read). */
export function compareRequest(s: RequestStatement, read: RequestRead | null, parts: readonly (readonly NamedTransfer[] | null)[]): RequestFindings {
  // The history archives name a transfer by its transaction only.
  const id = (t: { txHash: string; eventIndex: number }) => (read?.source === "history" ? t.txHash : transferKey(t));
  const shown = new Set(read?.transfers.map(id) ?? []);
  const at = new Map<string, number[]>();
  const f: RequestFindings = { verdict: "cannot-tell", foreign: [], outside: [], unread: [], duplicated: [], missing: [], count: null, range: null, sealed: [] };
  let named = 0;
  parts.forEach((items, i) => {
    const part = i + 1;
    if (items === null) {
      f.sealed.push(part);
      return;
    }
    for (const t of items) {
      named += 1;
      at.set(id(t), [...(at.get(id(t)) ?? []), part]);
      if (shown.has(id(t))) continue;
      const entry = { part, key: transferKey(t) };
      const p = t.party;
      if (p !== null && p.from !== s.account && p.to !== s.account) f.foreign.push(entry);
      else if (p !== null && read !== null && ((read.startKnown && p.ledger < read.firstLedger) || (read.endKnown && p.ledger > read.lastLedger))) f.outside.push(entry);
      else f.unread.push(entry);
    }
  });
  for (const [key, ps] of at) if (ps.length > 1) f.duplicated.push({ key, parts: ps });
  if (f.sealed.length === 0) {
    for (const t of read?.transfers ?? []) if (!at.has(id(t))) f.missing.push({ key: read!.source === "history" ? t.txHash : transferKey(t), ledger: t.ledger });
    if (named !== s.transfers) f.count = { stated: s.transfers, named };
  }
  if (s.wholePeriod && read?.startKnown && read.endKnown && (s.firstLedger !== read.firstLedger || s.lastLedger !== read.lastLedger)) f.range = { stated: [s.firstLedger, s.lastLedger], period: [read.firstLedger, read.lastLedger] };
  if (f.foreign.length || f.outside.length || f.duplicated.length || f.missing.length || f.count || f.range) f.verdict = "wrong";
  else if (read !== null && read.startKnown && read.endKnown && !f.sealed.length && !f.unread.length && !read.bySpender.length && !read.undecided.length) f.verdict = "complete";
  return f;
}

/** Where a read stops short of the period, or null when it covers it. */
export function reachOf(r: RequestRead): { en: string; pt: string } | null {
  const en: string[] = [];
  const pt: string[] = [];
  if (!r.startKnown) {
    en.push(`cannot tell before ledger ${r.firstLedger}, the oldest one that could be read: the period starts earlier`);
    pt.push(`não dá para saber antes do ledger ${r.firstLedger}, o mais antigo que pôde ser lido: o período começa antes`);
  }
  if (!r.endKnown) {
    en.push(`cannot tell after ledger ${r.lastLedger}, the last one that could be read: the period ends later`);
    pt.push(`não dá para saber depois do ledger ${r.lastLedger}, o último que pôde ser lido: o período termina depois`);
  }
  return en.length ? { en: en.join("; "), pt: pt.join("; ") } : null;
}

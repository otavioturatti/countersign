/**
 * The authority's side of a request by account and period
 * (packages/core/src/request.ts): from what the network shows for the
 * account, the parts of at most 8 transfers, in chain order, and the one
 * statement they are bound to; then one warrant per part, each with the same
 * order text, which ends with the statement.
 *
 * The scopes and their salts are fixed before the first warrant opens (the
 * statement lists every scope hash), so a run that stops half way is
 * continued from the prepared request, never prepared again.
 */

import { randomBytes } from "node:crypto";

import type { WarrantApi } from "@warrant/chain";
import { MAX_ORDER_TEXT, fromHex, parseStatement, reachOf, renderStatement, scopeHash, splitRequest, toHex, utcText, withStatement, type RequestRead, type RequestStatement, type ScopeItem } from "@warrant/core";

import { openWarrant, type AuthorityIdentity, type OpenedWarrant } from "./authority-core.js";

export interface RequestQuery {
  contract: string;
  token: string;
  account: string;
  /** Unix seconds: from included, to not included. */
  from: number;
  to: number;
}

export interface PreparedRequest {
  statement: RequestStatement;
  parts: { items: ScopeItem[]; salt: Uint8Array }[];
}

/** A moment in UTC, in unix seconds: a date (its first second) or a date and time that ends in Z. Any other form is refused, since it would be read in this computer's time zone. */
export function dateUtc(text: string): number {
  const t = text.trim();
  const ms = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?Z)?$/.test(t) ? Date.parse(t) : NaN;
  // Date.parse rolls 2026-02-30 over to March: what it read must be what was written.
  if (Number.isNaN(ms) || !new Date(ms).toISOString().startsWith(t.slice(0, 10))) throw new Error(`not a date in UTC (2026-12-20, or 2026-12-20T10:00Z): ${text}`);
  return ms / 1000;
}

/** The parts and the statement of a request. A period that could not be read whole is refused, unless `partial`: the statement then says so. */
export function prepareRequest(q: RequestQuery, read: RequestRead, opts: { partial?: boolean } = {}): PreparedRequest {
  const reach = reachOf(read);
  if (reach && !opts.partial) throw new Error(`${reach.en}. Nothing was opened: ask for a period the network still shows, or add --partial, and the statement will say that the period was not read whole`);
  if (read.transfers.length === 0) throw new Error(`the network shows no confidential transfer of ${q.account} from ${utcText(q.from)} until ${utcText(q.to)} in this token${reach ? `, and ${reach.en}` : ""}: there is nothing to open`);
  const items = read.transfers.map((t): ScopeItem => ({ event: { txHash: fromHex(t.txHash), eventIndex: t.eventIndex }, rE: fromHex(t.rE) }));
  const parts = splitRequest(items).map((part) => ({ items: part, salt: new Uint8Array(randomBytes(32)) }));
  const statement: RequestStatement = {
    contract: q.contract,
    token: q.token,
    account: q.account,
    from: q.from,
    to: q.to,
    firstLedger: read.firstLedger,
    lastLedger: read.lastLedger,
    wholePeriod: reach === null,
    transfers: items.length,
    parts: parts.map((p) => toHex(scopeHash(p.items, p.salt))),
  };
  renderStatement(statement);
  return { statement, parts };
}

/** The prepared request as JSON. It holds the scopes and their salts: secret until the notice date. */
export function preparedToJson(p: PreparedRequest): unknown {
  return { version: 1, statement: renderStatement(p.statement), parts: p.parts.map((x) => ({ salt: toHex(x.salt), items: x.items.map((i) => ({ tx: toHex(i.event.txHash), eventIndex: i.event.eventIndex, rE: toHex(i.rE) })) })) };
}

export function preparedFromJson(json: unknown): PreparedRequest {
  const f = json as { version?: unknown; statement: string; parts: { salt: string; items: { tx: string; eventIndex: number; rE: string }[] }[] };
  if (f?.version !== 1) throw new Error("not a request prepared by npm run authority -- request");
  const statement = parseStatement(f.statement);
  const parts = f.parts.map((x) => ({ salt: fromHex(x.salt), items: x.items.map((i) => ({ event: { txHash: fromHex(i.tx), eventIndex: i.eventIndex }, rE: fromHex(i.rE) })) }));
  if (parts.length !== statement.parts.length || parts.some((p, i) => toHex(scopeHash(p.items, p.salt)) !== statement.parts[i])) throw new Error("the prepared request does not match its own statement");
  return { statement, parts };
}

export interface OpenedPart {
  part: number;
  id: number;
  /** Null: this part was already open, by an earlier run. */
  opened: OpenedWarrant | null;
}

/** Opens one warrant per part that is not on chain yet. `onOpened` runs after each one, before the next: what it files is not lost if a later one fails. */
export async function openRequest(chain: WarrantApi, auth: AuthorityIdentity, p: PreparedRequest, o: { legalText: string; noticeIn: number; expiresIn: number; checked?: boolean }, onOpened: (w: OpenedWarrant, part: number) => void = () => undefined): Promise<OpenedPart[]> {
  if (p.statement.contract !== chain.contractId) throw new Error(`the request was prepared for contract ${p.statement.contract}, not ${chain.contractId}`);
  const legalText = withStatement(o.legalText, p.statement);
  const bytes = new TextEncoder().encode(legalText).length;
  if (bytes > MAX_ORDER_TEXT) throw new Error(`the order text and the statement of ${p.parts.length} part(s) take ${bytes} bytes, and an order text has at most ${MAX_ORDER_TEXT} bytes: shorten the text, or ask for a shorter period`);
  const known = new Map<string, number>();
  for (let id = 1; id <= (await chain.warrantCount()); id += 1) {
    const w = await chain.warrant(id);
    // One that expired before two approvals can be opened again: the same scope, the same statement.
    if (w && w.authority === auth.address && (await chain.status(id)).state !== "Expired") known.set(toHex(w.scopeHash), id);
  }
  const out: OpenedPart[] = [];
  for (const [i, part] of p.parts.entries()) {
    const have = known.get(p.statement.parts[i]!);
    if (have !== undefined) {
      out.push({ part: i + 1, id: have, opened: null });
      continue;
    }
    const w = await openWarrant(chain, auth, { items: part.items, scopeSalt: part.salt, legalText, noticeIn: o.noticeIn, expiresIn: o.expiresIn, ...(o.checked === undefined ? {} : { checked: o.checked }) });
    onOpened(w, i + 1);
    out.push({ part: i + 1, id: w.id, opened: w });
  }
  return out;
}

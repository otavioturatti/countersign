/**
 * The public's check of a request by account and period
 * (packages/core/src/request.ts): once the order texts of its warrants are
 * published with their salts, anyone sees that they carry one statement, which
 * of the instance's warrants are its parts, and, from the revealed scopes,
 * whether together they name exactly the transfers the network shows for that
 * account and period. verify.ts prints these lines; runHolder does for the
 * account that asks.
 */

import { compareRequest, fromHex, parseStatement, publishedOrderMatches, reachOf, renderStatement, statementIn, utcText, type NamedTransfer, type RequestRead, type RequestStatement } from "@warrant/core";

import type { CheckLine } from "./checks.js";
import { eventKey, type Snapshot, type WarrantJson } from "./snapshot.js";

// Not chain's errorMessage: the page bundles this file, through collect.ts, without packages/chain.
const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export interface RequestGroup {
  statement: RequestStatement;
  text: string;
  authority: string;
  /** The warrant of each part, by its scope hash; null: none on the instance. */
  warrants: (WarrantJson | null)[];
  /** The warrants whose published order text carries the statement. */
  carriers: number[];
}

/** The published order text of a warrant, when its salt opens the commitment on chain. */
function committedText(w: WarrantJson): string | null {
  if (w.legalText === undefined || !w.legalSalt || !/^[0-9a-f]{64}$/.test(w.legalSalt)) return null;
  return publishedOrderMatches(fromHex(w.warrant.legalBasisHash), w.legalText, fromHex(w.legalSalt)) ? w.legalText : null;
}

/** The warrants of `authority` that are the parts of a statement. A part opened twice (after an expiry): the one with a scope, else the last. */
function partsOf(warrants: readonly WarrantJson[], s: RequestStatement, authority: string): (WarrantJson | null)[] {
  return s.parts.map((hash) => {
    const same = warrants.filter((w) => w.warrant.authority === authority && w.warrant.scopeHash === hash);
    return same.find((w) => w.scope !== null) ?? same.at(-1) ?? null;
  });
}

/** The requests whose statement is published, each once, with the warrants that carry it; and the order texts whose statement cannot be read. */
export function requestsOf(warrants: readonly WarrantJson[]): { groups: RequestGroup[]; damaged: { id: number; why: string }[] } {
  const groups = new Map<string, RequestGroup>();
  const damaged: { id: number; why: string }[] = [];
  for (const w of warrants) {
    const text = committedText(w);
    if (text === null) continue;
    try {
      const found = statementIn(text);
      if (!found) continue;
      const key = `${w.warrant.authority} ${found.text}`;
      const g = groups.get(key) ?? { ...found, authority: w.warrant.authority, warrants: partsOf(warrants, found.statement, w.warrant.authority), carriers: [] };
      g.carriers.push(w.id);
      groups.set(key, g);
    } catch (err) {
      damaged.push({ id: w.id, why: errorMessage(err) });
    }
  }
  return { groups: [...groups.values()], damaged };
}

export const partIds = (g: RequestGroup): number[] => g.warrants.flatMap((w) => (w ? [w.id] : []));
export const requestTitle = (g: RequestGroup): string => `Request by account and period: warrant${partIds(g).length === 1 ? "" : "s"} ${partIds(g).join(", ") || "(none)"}`;

/** At most this many transfers are named one by one in a line's group. */
const LISTED = 20;

/** The parts of one request against what `read` shows (null: nothing, because of `unread`). `where`: what the read is worth, in words. */
export function requestChecks(s: Snapshot, g: RequestGroup, read: RequestRead | null, o: { unread?: string; where?: string } = {}): CheckLine[] {
  const r = g.statement;
  const n = r.parts.length;
  const out: CheckLine[] = [];
  const line = (verdict: CheckLine["verdict"], text: string) => void out.push({ verdict, text });
  line("info", `the statement in the order: every transfer of account ${r.account} in token ${r.token} from ${utcText(r.from)} until ${utcText(r.to)}, ${r.transfers} transfer(s) in ${n} part(s); the authority read ledgers ${r.firstLedger} to ${r.lastLedger}, ${r.wholePeriod ? "the whole period" : "not the whole period"}`);
  if (r.contract !== s.contract || r.token !== s.token) {
    line("fail", `the statement is about contract ${r.contract} and token ${r.token}, not this instance and its token`);
    return out;
  }
  const outsiders = g.carriers.filter((id) => !partIds(g).includes(id) && !r.parts.includes(s.warrants.find((w) => w.id === id)!.warrant.scopeHash));
  for (const id of outsiders) line("fail", `warrant ${id} carries the statement, and the statement does not list its scope`);
  const named = g.warrants.map((w, i): NamedTransfer[] | null => {
    if (!w) {
      line("fail", `part ${i + 1} of ${n}: no warrant on this instance has the scope hash the statement lists (${r.parts[i]!.slice(0, 16)}...)`);
      return null;
    }
    const text = committedText(w);
    if (text !== null && !text.endsWith(g.text)) line("fail", `part ${i + 1} of ${n}: the published order text of warrant ${w.id} does not carry the same statement`);
    else line(text === null ? "unchecked" : "ok", `part ${i + 1} of ${n}: warrant ${w.id}, its scope hash is the one the statement lists${text === null ? "; its order text is not published, so that it carries the same statement is not checked" : ", and its order text carries the same statement (salt and text give legal_basis_hash)"}${w.scope ? `; ${w.scope.items.length} transfer(s) revealed` : ""}`);
    return (
      w.scope?.items.map((it) => {
        const t = s.transfers.find((x) => eventKey(x.event) === eventKey(it.event));
        return { txHash: it.event.txHash, eventIndex: it.event.eventIndex, party: t ? { from: t.transfer.from, to: t.transfer.to, ledger: t.ledger } : null };
      }) ?? null
    );
  });

  const f = compareRequest(r, read, named);
  const rest = (k: number) => {
    if (k > LISTED) line("info", `and ${k - LISTED} more`);
  };
  for (const x of f.missing.slice(0, LISTED)) line("fail", `MISSING: transfer ${x.key} in ledger ${x.ledger} is of that account and period, and no part names it`);
  rest(f.missing.length);
  for (const x of f.foreign.slice(0, LISTED)) line("fail", `EXTRA: part ${x.part} names transfer ${x.key}, of another account`);
  rest(f.foreign.length);
  for (const x of f.outside.slice(0, LISTED)) line("fail", `EXTRA: part ${x.part} names transfer ${x.key}, of that account and outside the period`);
  rest(f.outside.length);
  for (const x of f.duplicated.slice(0, LISTED)) line("fail", `REPEATED: transfer ${x.key} is named by parts ${x.parts.join(" and ")}`);
  if (f.count) line("fail", `the statement says ${f.count.stated} transfers, and its parts name ${f.count.named}`);
  if (f.range) line("fail", `the statement says that the whole period is ledgers ${f.range.stated.join(" to ")}, and it is ledgers ${f.range.period.join(" to ")}`);
  const by = o.where ? `, ${o.where}` : "";
  if (f.verdict === "complete" && !out.some((l) => l.verdict === "fail")) {
    line("ok", `COMPLETE: warrant${n === 1 ? "" : "s"} ${partIds(g).join(", ")} together name exactly the ${r.transfers} transfers the network shows for that account and period (ledgers ${read!.firstLedger} to ${read!.lastLedger}${by}), each one once`);
  } else if (f.verdict === "cannot-tell") {
    const why: string[] = [];
    const reach = read ? (reachOf(read)?.en ?? null) : (o.unread ?? "the network was not asked for the account's transfers");
    if (reach) why.push(read && o.unread ? `${reach} (${o.unread})` : reach);
    for (const k of f.sealed) {
      const w = g.warrants[k - 1];
      if (w) why.push(`part ${k} (warrant ${w.id}, ${w.status.state}) is still sealed: its scope is not revealed`);
    }
    if (read && f.unread.length) why.push(`${f.unread.length} named transfer(s) could not be placed in the period: ${f.unread.slice(0, 3).map((x) => x.key).join(", ")}${f.unread.length > 3 ? ", ..." : ""}`);
    if (read?.bySpender.length) why.push(`the account also has ${read.bySpender.length} transfer(s) made through a spender, which a warrant cannot open: ${read.bySpender.slice(0, 3).join(", ")}`);
    if (read?.undecided.length) why.push(`${read.undecided.length} transaction(s) touch the account's entry in the token through a call that could not be judged: ${read.undecided.slice(0, 3).join(", ")}`);
    // Every part that is nowhere has its own FAIL line above.
    if (why.length) line("unchecked", `CANNOT TELL whether the request is complete${by}: ${why.join("; ")}`);
  }
  return out;
}

/** The statement someone holds (--statement <file>) against the ones the chain commits to. */
export function statementChecks(s: Snapshot, held: string, source: string): CheckLine[] {
  const what = `the statement in ${source}`;
  let r: RequestStatement;
  // A final line break is the editor's, not the statement's.
  const text = held.replace(/\r\n/g, "\n").replace(/\n+$/, "");
  try {
    r = parseStatement(text);
  } catch (err) {
    return [{ verdict: "fail", text: `${what} cannot be read: ${errorMessage(err)}` }];
  }
  if (r.contract !== s.contract) return [{ verdict: "fail", text: `${what} is about contract ${r.contract}, not ${s.contract}` }];
  const parts = s.warrants.filter((w) => r.parts.includes(w.warrant.scopeHash));
  if (parts.length === 0) return [{ verdict: "fail", text: `${what}: no warrant of this instance has a scope hash it lists` }];
  const other = parts.filter((w) => {
    const t = committedText(w);
    return t !== null && !t.endsWith(`\n${renderStatement(r)}`);
  });
  if (other.length) return [{ verdict: "fail", text: `${what} is not the one committed on chain: the order text of warrant ${other.map((w) => w.id).join(", ")}, whose salt and text give legal_basis_hash, carries another one or none` }];
  const sealed = parts.filter((w) => committedText(w) === null);
  if (sealed.length) return [{ verdict: "unchecked", text: `${what} lists the scope of warrant ${parts.map((w) => w.id).join(", ")}; the order text of warrant ${sealed.map((w) => w.id).join(", ")} is still sealed, so that the chain commits to this statement is not checked` }];
  return [{ verdict: "ok", text: `${what} is the one in the order text of warrants ${parts.map((w) => w.id).join(", ")}, which legal_basis_hash commits to on chain` }];
}

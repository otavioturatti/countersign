/**
 * What verify says of a checked warrant (contracts/warrant/src/checked.rs):
 * every part the contract accepted is verified again here from public data,
 * and once the scope is revealed every blinded point is recomputed from its
 * salt. Nothing is taken from the contract's own verdicts except to compare.
 */

import { MAX_ITEMS, toHex, verifyPart, wrongPoints } from "@warrant/core";

import type { CheckLine } from "./checks.js";
import { eventKey, scopeItemOf, unhex, type RefusedPartJson, type Snapshot, type WarrantJson } from "./snapshot.js";

export interface CheckedInput {
  wj: WarrantJson;
  /** K_i of the warrant's generation of shares, and the authority's key; null when the snapshot has none. */
  keyOf: (guardian: number) => Uint8Array | null;
  authorityKey: Uint8Array | null;
  instance: Uint8Array;
  /** The transaction of an event of this warrant. */
  tx: (name: string, match?: (data: Record<string, unknown>) => boolean) => string | undefined;
}

const line = (verdict: CheckLine["verdict"], text: string, tx?: string): CheckLine => ({ verdict, text, ...(tx ? { tx } : {}) });

/** The approvers of a checked warrant with some but not all of their parts on chain. */
export const partialOf = (wj: WarrantJson): number[] => wj.warrant.approvals.filter((g) => !wj.warrant.delivered.includes(g) && wj.checked?.parts.some((d) => d.guardian === g && d.parts.length > 0));

/** Before and after the notice date: the points and each guardian's parts. */
export function partLines(o: CheckedInput): CheckLine[] {
  const { warrant: w, id, checked } = o.wj;
  if (!checked) return [];
  const out: CheckLine[] = [];
  out.push(
    checked.points.length === MAX_ITEMS
      ? line("ok", `checked warrant: its ${MAX_ITEMS} blinded points were published when it was opened; until the scope is revealed they show neither its transfers nor how many it names`, o.tx("points_sealed"))
      : line("fail", `checked warrant with ${checked.points.length} blinded points instead of ${MAX_ITEMS}`),
  );
  for (const d of checked.parts) {
    const g = d.guardian;
    const Ki = o.keyOf(g);
    const slots = new Set(d.parts.map((p) => p.slot));
    const bad = d.parts.filter((p) => {
      const b = checked.points[p.slot];
      return !b || !Ki || !o.authorityKey || !verifyPart({ u: unhex(p.u), v: unhex(p.v), proof: unhex(p.proof) }, g, Ki, unhex(b), o.authorityKey, o.instance, id, p.slot);
    });
    const whole = slots.size === MAX_ITEMS && d.parts.length === MAX_ITEMS;
    const tx = o.tx("delivery_completed", (x) => Number(x.guardian) === g);
    if (!w.approvals.includes(g)) out.push(line("fail", `guardian ${g} posted parts without approving`));
    else if (bad.length > 0) out.push(line("fail", `guardian ${g}: the contract holds part(s) that do NOT verify here: slot ${bad.map((p) => p.slot).join(", ")}`));
    else if (whole !== w.delivered.includes(g) || whole !== (d.completedAt !== null)) out.push(line("fail", `guardian ${g}: ${slots.size} of ${MAX_ITEMS} parts on chain, but the contract lists it as ${w.delivered.includes(g) ? "delivered" : "not delivered"}`));
    else if (d.completedAt !== null && d.completedAt > w.expiresAt) out.push(line("fail", `guardian ${g} delivered after expiry`));
    else if (whole) out.push(line("ok", `guardian ${g} delivered (it approved; before expiry): the contract accepted its ${MAX_ITEMS} parts when they were posted, and each verifies again here against K_${g}, the blinded point and the authority's key`, tx));
    else out.push(line("info", `guardian ${g} posted ${slots.size} of ${MAX_ITEMS} parts; each verifies here`));
  }
  const missing = w.delivered.filter((g) => !checked.parts.some((d) => d.guardian === g));
  if (missing.length > 0) out.push(line("fail", `guardian(s) ${missing.join(", ")} delivered, but their parts could not be read: they were NOT checked`));
  const partial = partialOf(o.wj);
  const listed = o.wj.status.partial;
  if (listed && [...listed].sort().join() !== [...partial].sort().join()) out.push(line("fail", `the contract lists [${listed.join(",")}] as partly delivered, but guardians [${partial.join(",")}] posted some of their parts`));
  // Two parts for one slot open the transfer it stands for, whole deliveries or not.
  const met = w.delivered.length >= 2 ? [] : checked.points.map((_, slot) => slot).filter((slot) => checked.parts.filter((d) => d.parts.some((p) => p.slot === slot)).length >= 2);
  if (met.length > 0) {
    const { scope } = o.wj;
    const said = (slots: number[], what: string) => `slot(s) ${slots.join(", ")}: the parts of two guardians are on chain, ${what}`;
    const listed = `while the contract lists ${w.delivered.length} guardian(s) as delivered`;
    if (!scope) out.push(line("warn", said(met, `so the authority can already open the transfer there if the sealed scope names one, ${listed}. The scope is owed at the notice date as after two whole deliveries`)));
    else {
      // A false point stands for something else than the scope says: its own line (pointLines) reports it.
      const wrong = wrongPoints(scope.items.map(scopeItemOf), unhex(scope.salt), checked.points.map(unhex));
      const named = met.filter((slot) => slot < scope.items.length && !wrong.includes(slot));
      const empty = met.filter((slot) => slot >= scope.items.length && !wrong.includes(slot));
      const fault = met.filter((slot) => wrong.includes(slot));
      if (named.length > 0) out.push(line("info", said(named, `so the authority can open the transfer the scope names there, ${listed}; the scope was revealed all the same`)));
      if (empty.length > 0) out.push(line("info", said(empty, "but the scope names no transfer there: they open nothing")));
      if (fault.length > 0) out.push(line("info", said(fault, "and the blinded point there is not the one the scope gives: they open whatever that point stands for")));
    }
  }
  return out;
}

/** Horizon's last ledger may trail the RPC's by this many (10 minutes) before the reading counts as cut short. */
const HORIZON_LAG = 120;

/** A refused part against its warrant. `seat`: the guardian whose account sent it, in the warrant's generation of shares (null: a guardian of another one). */
export interface RefusedPart {
  part: RefusedPartJson;
  seat: number | null;
  /** The guardian the call names as its author, when it is another account. */
  as?: string;
  /** It is the part the contract asks for there: refused for another reason (no vote, too late, already given). */
  right: boolean;
  /** The contract holds that guardian's part for that slot: a right one refused on top of it leaves nothing new. */
  held: boolean;
}

/** The refused parts of a warrant, each verified here as the contract does. */
export function refusedOf(s: Snapshot, o: CheckedInput): RefusedPart[] {
  const { id, checked, warrant: w } = o.wj;
  const guardians = s.generations?.find((g) => g.generation === (w.generation ?? 1))?.guardians ?? s.guardians;
  const seatOf = (address: string | null) => guardians.find((g) => g.address === address)?.index ?? null;
  return (s.refused?.read?.parts ?? [])
    .filter((p) => p.warrant === id)
    .map((part) => {
      const [seat, author] = [seatOf(part.account), seatOf(part.caller)];
      const b = part.slot === null ? undefined : checked?.points[part.slot];
      const Ki = author === null ? null : o.keyOf(author);
      const right = b !== undefined && Ki !== null && author !== null && o.authorityKey !== null && verifyPart({ u: unhex(part.u), v: unhex(part.v), proof: unhex(part.proof) }, author, Ki, unhex(b), o.authorityKey, o.instance, id, part.slot!);
      const held = checked?.parts.some((d) => d.guardian === author && d.parts.some((x) => x.slot === part.slot)) ?? false;
      return { part, seat, right, held, ...(part.caller !== null && part.caller !== part.account ? { as: author === null ? part.caller : `guardian ${author}` } : {}) };
    });
}

/**
 * What the contract refused and its state does not show: one line for each part, then how far this looked. A part
 * is a warning when the authority got something from it that the contract does not hold.
 */
export function refusedLines(s: Snapshot, o: CheckedInput): CheckLine[] {
  const { id } = o.wj;
  const found = refusedOf(s, o);
  const lines = found.map((r): CheckLine => {
    const { part: p } = r;
    const who = r.seat === null ? `account ${p.account}, a guardian of another generation of shares` : `guardian ${r.seat}`;
    const where = `${who}, warrant ${id}, ${p.slot === null ? "no slot (the call is malformed)" : `slot ${p.slot}`}${r.as ? `, in ${r.as}'s name` : ""}`;
    if (r.right && r.held) return line("info", `refused again: ${where}: a right part for a slot the contract has one for already; it leaves nothing new`, p.tx);
    const left = `the failed transaction signed by the guardian's account${p.signed ? "" : " (not with the account's own key)"}`;
    if (r.right) return line("warn", `REFUSED PART: ${where}: it is the right one, sent when the contract would not take it (no vote, or too late); the contract kept nothing, but the part is public in ${left}, and the authority can decrypt it: with another guardian's part for slot ${p.slot}, it opens the transfer there if the scope names one`, p.tx);
    return line("warn", `REFUSED PART: ${where}: it does not verify against the warrant's blinded point there, so the contract kept nothing and suspended nobody; its bytes stay public in ${left}, and the authority can decrypt them. What it is a part of cannot be told from here; one guardian's part opens nothing by itself, the parts of two guardians for the same transfer open it`, p.tx);
  });
  if (!o.wj.checked) return lines;
  const { refused } = s;
  if (!refused) return [...lines, line("info", "this reading did not look for refused parts (the failed transactions of the guardians' accounts)")];
  if (!refused.read) return [...lines, line("unchecked", `refused parts were NOT looked for: the failed transactions of the guardians' accounts could not be read (${refused.why ?? "no reason recorded"})`)];
  const r = refused.read;
  const n = found.length;
  lines.push(line("info", `failed transactions of the guardians' accounts, ledgers ${r.fromLedger} to ${r.toLedger}, as the testnet's Horizon lists them: ${n === 0 ? "no part" : `${n} ${n === 1 ? "part" : "parts"}`} refused for this warrant. Only calls to deliver_item from those accounts are looked at: what a guardian sends in another call, from another account or outside the network does not show`));
  if (r.oldestLedger > (s.deployedLedger ?? 0) && s.deployedLedger !== undefined) lines.push(line("unchecked", `refused parts before ledger ${r.oldestLedger} were NOT looked for: Horizon no longer has them, and the instance is of ledger ${s.deployedLedger}`));
  if (s.ledger - r.toLedger > HORIZON_LAG) lines.push(line("unchecked", `refused parts after ledger ${r.toLedger} were NOT looked for: the list read of the guardians' failed transactions ends there, ${s.ledger - r.toLedger} ledgers before this reading; npm run verify reads it from Horizon again`));
  return lines;
}

/** Whether a line warns of a refused part, and the words a count's explanation of its warnings then adds: no state of the contract records one. */
export const isRefusedPart = (l: Pick<CheckLine, "verdict" | "text">): boolean => l.verdict === "warn" && l.text.startsWith("REFUSED PART");
export const refusedNote = (lines: readonly CheckLine[]): string => (lines.some(isRefusedPart) ? ", a part it refused" : "");

export interface PointLines {
  lines: CheckLine[];
  /** The violations the wrong points already recorded give, to compare with the contract's list. */
  violations: { guardian: number; kind: "OutOfScope" | "WrongPoint"; event: string; slot: number }[];
}

/** A blinded point of the authority's that the revealed scope and salt do not give. `recordedAt`: when the contract recorded it, or null. */
export interface AuthorityFault {
  slot: number;
  guardians: number[];
  recordedAt: number | null;
}

/** The authority's false points: those recomputed here, and any the contract recorded. */
export function authorityFaults(wj: WarrantJson): AuthorityFault[] {
  const { scope, checked } = wj;
  if (!checked) return [];
  const recorded = checked.faults.map((f) => ({ slot: f.slot, guardians: [...f.guardians], recordedAt: f.recordedAt }));
  const wrong = scope ? wrongPoints(scope.items.map(scopeItemOf), unhex(scope.salt), checked.points.map(unhex)) : [];
  return [...recorded, ...wrong.filter((slot) => !recorded.some((f) => f.slot === slot)).map((slot) => ({ slot, guardians: [], recordedAt: null }))].sort((a, b) => a.slot - b.slot);
}

/** After the reveal: every blinded point recomputed from the public salt and scope, and the recorded faults. */
export function pointLines(o: CheckedInput): PointLines {
  const { id, scope, checked } = o.wj;
  if (!scope || !checked) return { lines: [], violations: [] };
  const n = scope.items.length;
  const wrong = wrongPoints(scope.items.map(scopeItemOf), unhex(scope.salt), checked.points.map(unhex));
  const lines: CheckLine[] = [];
  const violations: PointLines["violations"] = [];
  if (wrong.length === 0) lines.push(line("ok", `the ${MAX_ITEMS} blinded points, recomputed here from the revealed salt and scope, are the published ones: ${n} for the transfers named, ${MAX_ITEMS - n} that stand for none`));
  for (const slot of wrong) {
    const fault = checked.faults.find((f) => f.slot === slot);
    const what = `VIOLATION of the authority: blinded point ${slot} is not the one the revealed scope and salt give${slot < n ? "" : " (a slot past the transfers it names)"}`;
    lines.push(line("warn", fault ? `${what}, recorded by the contract${fault.guardians.length ? `; guardian(s) ${fault.guardians.join(", ")} had given a part for it` : "; no guardian gave a part for it"}` : `${what}; anyone can have the contract record it (challenge_point ${id} ${slot})`, o.tx("point_checked", (x) => Number(x.slot) === slot)));
    if (!fault) continue;
    const item = scope.items[slot];
    const event = item ? eventKey(item.event) : eventKey({ txHash: toHex(new Uint8Array(32)), eventIndex: slot });
    for (const guardian of fault.guardians) violations.push({ guardian, kind: item ? "WrongPoint" : "OutOfScope", event, slot });
  }
  const untrue = checked.faults.filter((f) => !wrong.includes(f.slot));
  if (untrue.length > 0) lines.push(line("fail", `the contract records blinded point(s) ${untrue.map((f) => f.slot).join(", ")} as wrong, but they are right here`));
  return { lines, violations };
}

/** The part of guardian `g` an evidence file relies on: for the slot of its transfer, verified here. Null: no such part. */
export function evidencePart(o: CheckedInput, g: number, slot: number): boolean | null {
  const p = o.wj.checked?.parts.find((d) => d.guardian === g)?.parts.find((x) => x.slot === slot);
  const b = o.wj.checked?.points[slot];
  const Ki = o.keyOf(g);
  if (!p || !b) return null;
  return Ki !== null && o.authorityKey !== null && verifyPart({ u: unhex(p.u), v: unhex(p.v), proof: unhex(p.proof) }, g, Ki, unhex(b), o.authorityKey, o.instance, o.wj.id, slot);
}

/**
 * A recorded snapshot against itself. The record holds many facts twice: the contract's state, and the event the
 * contract emitted when it wrote it. checks.ts recomputes the cryptography from the state; this compares the two
 * copies, so that a date, a vote or a commitment changed in one of them does not pass in npm run verify -- --snapshot.
 *
 * It says nothing of what is missing: the RPC forgets events after about 7 days, so a record may lack any of them.
 * An event of a ledger after the record's is left alone too (collect.ts reads the ledger first, the state later).
 * Used only for a recorded file: read live, both copies come from the same network.
 */

import { scopeHash, toHex } from "@warrant/core";

import { isoTime, short, type CheckLine } from "./checks.js";
import { eventKey, scopeItemOf, unhex, type EventJson, type Snapshot, type WarrantJson } from "./snapshot.js";

const seconds = (closedAt: string): number => Date.parse(closedAt) / 1000;
const same = (a: readonly unknown[], b: readonly unknown[]): boolean => a.map(String).sort().join() === b.map(String).sort().join();

/** Every contradiction found, each a failure; empty when the two copies agree. */
export function recordContradictions(s: Snapshot): CheckLine[] {
  const out: CheckLine[] = [];
  const say = (text: string, tx?: string) => void out.push({ verdict: "fail", text: `the record contradicts itself: ${text}`, ...(tx ? { tx } : {}) });

  if (Date.parse(s.takenAt) !== s.ledgerTime * 1000) say(`it was taken at ${s.takenAt}, and its ledger ${s.ledger} closed at ${isoTime(s.ledgerTime)}`);

  const events = s.events.filter((e) => e.ledger <= s.ledger);
  const txs = new Map(s.txs.map((t) => [t.hash, t] as const));
  for (const e of s.txs.length > 0 ? events : []) {
    const t = txs.get(e.txHash);
    if (!t && !s.gaps.some((g) => g.includes(e.txHash))) say(`its ${e.name} event is of transaction ${short(e.txHash)}, which is not among its transactions`, e.txHash);
    else if (t && t.ledger !== e.ledger) say(`its ${e.name} event is of ledger ${e.ledger}, and transaction ${short(e.txHash)} of ledger ${t.ledger}`, e.txHash);
  }

  // The current guardians and their K_i are kept with their generation of shares too.
  const gen = s.generations?.at(-1);
  if (gen) {
    const line = (g: { index: number; address: string; x25519: string; suspended: boolean }) => `${g.index} ${g.address} ${g.x25519} ${g.suspended}`;
    if (!same(gen.guardians.map(line), s.guardians.map(line))) say(`the guardians are not those of generation ${gen.generation} of the shares, the current one (address, X25519 key or suspension)`);
    if (s.groupKey && gen.verification.join() !== s.groupKey.verification.join()) say(`the K_i are not those of generation ${gen.generation} of the shares, the current one`);
  }

  for (const t of s.transfers) {
    if (t.transfer.txHash !== t.event.txHash || t.transfer.ledger !== t.ledger) say(`it gives transfer ${short(t.event.txHash)} of ledger ${t.ledger} as transaction ${short(t.transfer.txHash)} of ledger ${t.transfer.ledger}`, t.event.txHash);
    for (const r of s.requests ?? []) {
      const x = r.read?.transfers.find((y) => eventKey(y) === eventKey(t.event));
      if (x && (x.from !== t.transfer.from || x.to !== t.transfer.to || x.rE !== t.transfer.rE || x.ledger !== t.ledger)) say(`transfer ${short(t.event.txHash)} is not as the request's list of the account's transfers has it (sender, receiver, R_e or ledger)`, t.event.txHash);
    }
  }

  // An authority not active yet may propose itself again: its last event stands.
  const proposed = new Map(events.filter((e) => e.name === "authority_proposed").map((e) => [e.topics[0], e] as const));
  for (const e of events) {
    const d = (e.data ?? {}) as Record<string, unknown>;
    if (e.name === "dkg_round1") {
      const x = s.dkg.find((k) => k.epoch === e.topics[0])?.dealings.find((y) => y.dealer === e.topics[1]);
      if (x && (x.a0 !== d.a0 || x.a1 !== d.a1 || x.pok !== d.pok)) say(`dealer ${x.dealer}'s commitments of epoch ${String(e.topics[0])} are not those of its dkg_round1 event`, e.txHash);
    } else if (e.name === "dkg_confirmed") {
      const x = s.dkg.find((k) => k.epoch === e.topics[0]);
      if (x && !x.confirmed.includes(Number(e.topics[1]))) say(`epoch ${x.epoch} is not confirmed by guardian ${String(e.topics[1])}, and a dkg_confirmed event says that it is`, e.txHash);
    } else if (e.name === "key_set") {
      const gk = s.groupKey;
      if (gk && gk.epoch === e.topics[0] && gk.key !== d.key) say(`the group key is ${short(gk.key)}, and the key_set event says ${short(String(d.key))}`, e.txHash);
    } else if (e.name === "authority_proposed" && proposed.get(e.topics[0]) === e) {
      const a = s.authorities.find((x) => x.address === e.topics[0]);
      if (a && (a.key !== d.key || a.x25519 !== d.x25519 || a.labelHash !== d.label_hash)) say(`the keys of authority ${short(a.address)} are not those of its authority_proposed event`, e.txHash);
    } else if (e.name === "authority_active") {
      const a = s.authorities.find((x) => x.address === e.topics[0]);
      if (a && a.state !== "Active") say(`authority ${short(a.address)} is ${a.state}, and it has an authority_active event`, e.txHash);
    } else if (WARRANT_EVENTS.has(e.name)) {
      const w = s.warrants.find((x) => x.id === e.topics[0]);
      if (w) eventOfWarrant(w, e, d, say);
      else say(`its ${e.name} event is of warrant ${String(e.topics[0])}, which the record does not have`, e.txHash);
    }
  }
  for (const w of s.warrants) stateOfWarrant(w, say);
  return out;
}

type Say = (text: string, tx?: string) => void;

const WARRANT_EVENTS = new Set(["warrant_opened", "points_sealed", "warrant_vote", "warrant_approved", "warrant_rejected", "delivery_committed", "delivery_completed", "notice_extended", "scope_revealed", "scope_violation", "point_checked"]);

/** One event of a warrant against the warrant's state. */
function eventOfWarrant(wj: WarrantJson, e: EventJson, d: Record<string, unknown>, tell: Say): void {
  const { id, warrant: w, checked } = wj;
  const say = (text: string) => tell(`warrant ${id} ${text}`, e.txHash);
  const at = seconds(e.closedAt);
  const g = Number(d.guardian);
  switch (e.name) {
    case "warrant_opened":
      if (w.authority !== d.authority) say(`is of authority ${short(w.authority)}, and its warrant_opened event says ${short(String(d.authority))}`);
      if (w.scopeHash !== d.scope_hash) say(`has scope_hash ${short(w.scopeHash)}, and its warrant_opened event says ${short(String(d.scope_hash))}`);
      if (w.legalBasisHash !== d.legal_basis_hash) say(`has legal basis commitment ${short(w.legalBasisHash)}, and its warrant_opened event says ${short(String(d.legal_basis_hash))}`);
      if (w.expiresAt !== Number(d.expires_at)) say(`expires at ${isoTime(w.expiresAt)}, and its warrant_opened event says ${isoTime(Number(d.expires_at))}`);
      if (w.originalNoticeAt !== Number(d.notice_at)) say(`was opened with notice date ${isoTime(w.originalNoticeAt)}, and its warrant_opened event says ${isoTime(Number(d.notice_at))}`);
      if (w.openedAt !== at) say(`was opened at ${isoTime(w.openedAt)}, and its warrant_opened event is of ${isoTime(at)}`);
      break;
    case "points_sealed":
      if (checked && checked.points.join() !== (d.points as string[]).join()) say("has blinded points other than those of its points_sealed event");
      break;
    case "warrant_vote":
      if (!(d.approve === true ? w.approvals : w.rejections).includes(g)) say(`does not count the ${d.approve === true ? "approval" : "rejection"} that a warrant_vote event gives guardian ${g}`);
      break;
    case "warrant_approved":
    case "warrant_rejected": {
      const said = e.name === "warrant_approved" ? "Approved" : "Rejected";
      if (w.decision !== said) say(`is ${w.decision}, and it has a ${e.name} event`);
      break;
    }
    case "delivery_committed": {
      const x = wj.deliveries.find((y) => y.guardian === g);
      if (x && x.bundleHash !== d.bundle_hash) say(`has another commitment for guardian ${g}'s delivery than its delivery_committed event`);
      if (x && x.deliveredAt !== at) say(`dates guardian ${g}'s delivery ${isoTime(x.deliveredAt)}, and its delivery_committed event is of ${isoTime(at)}`);
      break;
    }
    case "delivery_completed": {
      const x = checked?.parts.find((y) => y.guardian === g);
      if (x && x.completedAt !== at) say(`dates guardian ${g}'s delivery ${x.completedAt === null ? "nowhere" : isoTime(x.completedAt)}, and its delivery_completed event is of ${isoTime(at)}`);
      break;
    }
    case "notice_extended":
      if (!wj.extensions.some((x) => x.orderHash === d.order_hash && x.newNoticeAt === Number(d.new_notice_at) && x.previousNoticeAt === Number(d.previous_notice_at))) say(`has no extension from ${isoTime(Number(d.previous_notice_at))} to ${isoTime(Number(d.new_notice_at))} under order ${short(String(d.order_hash))}, and a notice_extended event says so`);
      break;
    case "scope_revealed":
      if (!wj.scope) say("has no revealed scope, and it has a scope_revealed event");
      else if (wj.scope.revealedAt !== at) say(`had its scope revealed at ${isoTime(wj.scope.revealedAt)}, and its scope_revealed event is of ${isoTime(at)}`);
      break;
    case "scope_violation":
      if (!wj.violations.some((v) => v.guardian === g && v.slot === d.slot)) say(`does not list the violation that a scope_violation event gives guardian ${g}, slot ${String(d.slot)}`);
      break;
    case "point_checked":
      if (checked && checked.faults.some((f) => f.slot === d.slot) === d.valid) say(`${d.valid === true ? "records blinded point" : "does not record blinded point"} ${String(d.slot)} as wrong, and its point_checked event says it is ${d.valid === true ? "right" : "wrong"}`);
      break;
  }
}

/** The facts of one warrant that its own state gives twice. */
function stateOfWarrant(wj: WarrantJson, tell: Say): void {
  const { warrant: w, status: st, scope } = wj;
  const say = (text: string) => tell(`warrant ${wj.id} ${text}`);
  const lists = (["approvals", "rejections", "delivered", "published"] as const).filter((k) => !same(w[k], st[k]));
  if (lists.length > 0) say(`and its status() differ on ${lists.join(", ")}`);
  if (w.decision !== st.decision) say(`is ${w.decision}, and its status() says ${st.decision}`);
  if (w.noticeAt !== st.noticeAt) say(`has notice date ${isoTime(w.noticeAt)}, and its status() says ${isoTime(st.noticeAt)}`);
  if (!scope) return;
  if (w.revealedAt !== null && w.revealedAt !== scope.revealedAt) say(`was revealed at ${isoTime(w.revealedAt)}, and its scope at ${isoTime(scope.revealedAt)}`);
  // warrantChecks compares the scope of an approved warrant; one never approved can be revealed too.
  if (w.decision !== "Approved" && toHex(scopeHash(scope.items.map(scopeItemOf), unhex(scope.salt))) !== w.scopeHash) say(`has a revealed scope (${scope.items.map((x) => short(eventKey(x.event))).join(", ")}) that does not hash to its scope_hash`);
}

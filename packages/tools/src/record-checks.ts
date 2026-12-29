/**
 * A recorded snapshot against itself. The record holds many facts twice: the contract's state, and the event the
 * contract emitted when it wrote it. checks.ts recomputes the cryptography from the state; this compares the two
 * copies of the facts named below (dates, votes, commitments, violations, suspensions, counts), and
 * npm run verify -- --snapshot fails when they differ. It is a list, not a proof: a fact not named here, a fact whose
 * event is not in the record, and a fact changed in both copies alike all pass. Only the network settles those.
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
  clocks(s, events, say);
  // collect.ts reads the deployment with the transactions, or names it among the gaps.
  const deploy = s.txs.find((t) => t.hash === s.deployTx);
  if (s.deployTx !== undefined && s.txs.length > 0 && !deploy && !s.gaps.some((g) => g.includes(s.deployTx!))) say(`it was deployed by transaction ${short(s.deployTx)}, which is not among its transactions`, s.deployTx);
  if (deploy && s.deployedLedger !== undefined && deploy.ledger !== s.deployedLedger) say(`it was deployed in ledger ${s.deployedLedger}, and that transaction is of ledger ${deploy.ledger}`, deploy.hash);

  const txs = new Map(s.txs.map((t) => [t.hash, t] as const));
  for (const e of s.txs.length > 0 ? events : []) {
    const t = txs.get(e.txHash);
    if (!t && !s.gaps.some((g) => g.includes(e.txHash))) say(`its ${e.name} event is of transaction ${short(e.txHash)}, which is not among its transactions`, e.txHash);
    else if (t && t.ledger !== e.ledger) say(`its ${e.name} event is of ledger ${e.ledger}, and transaction ${short(e.txHash)} of ledger ${t.ledger}`, e.txHash);
  }

  // The current guardians and their K_i are kept with their generation of shares too.
  const gen = s.generations?.at(-1);
  if (gen) {
    const line = (g: { index: number; address: string; x25519: string; suspended: boolean; suspendedIn: number | null }) => `${g.index} ${g.address} ${g.x25519} ${g.suspended} ${g.suspendedIn}`;
    if (!same(gen.guardians.map(line), s.guardians.map(line))) say(`the guardians are not those of generation ${gen.generation} of the shares, the current one (address, X25519 key or suspension)`);
    if (s.groupKey && gen.verification.join() !== s.groupKey.verification.join()) say(`the K_i are not those of generation ${gen.generation} of the shares, the current one`);
  }

  if (s.dkg.length > 0 && s.epoch !== Math.max(...s.dkg.map((d) => d.epoch))) say(`it is in epoch ${s.epoch}, and its last key ceremony is of epoch ${Math.max(...s.dkg.map((d) => d.epoch))}`);
  for (const [k, g] of (s.generations ?? []).entries()) {
    if (g.generation !== k + 1) say(`it calls generation ${g.generation} the generation number ${k + 1} of the shares`);
    const next = s.generations![k + 1];
    if (next && g.endedAt !== next.startedAt) say(`generation ${g.generation} of the shares ended at ${g.endedAt === null ? "no date" : isoTime(g.endedAt)}, and generation ${next.generation} started at ${isoTime(next.startedAt)}`);
  }
  for (const g of s.guardians) {
    if (!g.suspended) {
      if (g.suspendedIn !== null) say(`guardian ${g.index} is not suspended, and it names warrant ${g.suspendedIn} as the one it was suspended in`);
    } else if (!violatedIn(s, g.address, g.suspendedIn)) say(`guardian ${g.index} is suspended in warrant ${g.suspendedIn ?? "?"}, which lists no violation of it`);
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
      took(s, e, "posted", say);
    } else if (e.name === "dkg_round2") {
      took(s, e, "shared", say);
    } else if (e.name === "dkg_confirmed") {
      const x = s.dkg.find((k) => k.epoch === e.topics[0]);
      if (x && !x.confirmed.includes(Number(e.topics[1]))) say(`epoch ${x.epoch} is not confirmed by guardian ${String(e.topics[1])}, and a dkg_confirmed event says that it is`, e.txHash);
      // The confirmation that made the key wrote it to the registry in the same call, and started the shares' first generation.
      const first = s.generations?.[0];
      const made = s.groupKey?.epoch === e.topics[0] && events.some((k) => k.name === "key_set" && k.txHash === e.txHash);
      if (x && made && x.updatedAt !== seconds(e.closedAt)) say(`the key ceremony of epoch ${x.epoch} ended at ${isoTime(x.updatedAt)}, and the key was made at ${isoTime(seconds(e.closedAt))}`, e.txHash);
      if (first && made && first.startedAt !== seconds(e.closedAt)) say(`generation 1 of the shares started at ${isoTime(first.startedAt)}, and the key was made at ${isoTime(seconds(e.closedAt))}`, e.txHash);
    } else if (e.name === "reshare_completed") {
      const x = s.generations?.find((k) => k.reshare === e.topics[0]);
      if (x && x.startedAt !== seconds(e.closedAt)) say(`generation ${x.generation} of the shares started at ${isoTime(x.startedAt)}, and its reshare_completed event is of ${isoTime(seconds(e.closedAt))}`, e.txHash);
    } else if (e.name === "key_set") {
      const gk = s.groupKey;
      if (gk && gk.epoch === e.topics[0] && gk.key !== d.key) say(`the group key is ${short(gk.key)}, and the key_set event says ${short(String(d.key))}`, e.txHash);
      if (gk && gk.epoch === e.topics[0] && !gk.inRegistry) say("the group key is not in the registry, and it has a key_set event", e.txHash);
      if (d.auditor_id !== s.auditorId) say(`its auditor id is ${s.auditorId}, and the key_set event says ${String(d.auditor_id)}`, e.txHash);
      if (gk && gk.epoch === e.topics[0] && gk.rotated !== d.rotated) say(`the group key ${gk.rotated ? "replaced a key" : "was the first key"} of the registry, and the key_set event says ${d.rotated === true ? "that it replaced one" : "that it was the first"}`, e.txHash);
    } else if (AUTHORITY_EVENTS.has(e.name) && !s.authorities.some((x) => x.address === e.topics[0])) {
      say(`its ${e.name} event is of authority ${short(String(e.topics[0]))}, which the record does not have`, e.txHash);
    } else if (e.name === "authority_approval") {
      const a = s.authorities.find((x) => x.address === e.topics[0]);
      // A new proposal, or a new set of guardians, drops the endorsements given before.
      const once = (s.generations?.length ?? 1) <= 1 && events.filter((x) => x.name === "authority_proposed" && x.topics[0] === e.topics[0]).length === 1;
      if (a && once && !a.approvals.includes(Number(d.guardian))) say(`authority ${short(a.address)} was not endorsed by guardian ${String(d.guardian)}, and an authority_approval event says that it was`, e.txHash);
    } else if (e.name === "authority_proposed" && proposed.get(e.topics[0]) === e) {
      const a = s.authorities.find((x) => x.address === e.topics[0]);
      if (a && (a.key !== d.key || a.x25519 !== d.x25519 || a.labelHash !== d.label_hash)) say(`the keys of authority ${short(a.address)} are not those of its authority_proposed event`, e.txHash);
    } else if (e.name === "authority_active") {
      const a = s.authorities.find((x) => x.address === e.topics[0]);
      if (a && a.state !== "Active") say(`authority ${short(a.address)} is ${a.state}, and it has an authority_active event`, e.txHash);
      if (a && !same(a.approvals, d.approvers as number[])) say(`authority ${short(a.address)} was endorsed by guardians [${a.approvals.join(",")}], and its authority_active event says [${(d.approvers as number[]).join(",")}]`, e.txHash);
    } else if (e.name === "guardian_suspended") {
      const [address, warrant] = [String(d.address), Number(d.warrant)];
      const now = s.guardians.find((x) => x.address === address);
      const known = [s.guardians, ...(s.generations ?? []).map((x) => x.guardians)];
      // Index 0: it had left the guardians by then.
      if (e.topics[0] !== 0 && !known.some((l) => l.some((x) => x.address === address && x.index === e.topics[0]))) say(`a guardian_suspended event is of guardian ${String(e.topics[0])}, ${short(address)}, and no guardian ${String(e.topics[0])} of the record has that address`, e.txHash);
      else if (now && (!now.suspended || now.suspendedIn !== warrant)) say(`guardian ${now.index} is ${now.suspended ? `suspended in warrant ${now.suspendedIn ?? "?"}` : "not suspended"}, and a guardian_suspended event says that it was, in warrant ${warrant}`, e.txHash);
      else if (!violatedIn(s, address, warrant)) say(`a guardian_suspended event is of ${short(address)} in warrant ${warrant}, which lists no violation of it`, e.txHash);
    } else if (WARRANT_EVENTS.has(e.name)) {
      const w = s.warrants.find((x) => x.id === e.topics[0]);
      if (w) eventOfWarrant(w, e, d, say);
      else say(`its ${e.name} event is of warrant ${String(e.topics[0])}, which the record does not have`, e.txHash);
    }
  }
  for (const w of s.warrants) stateOfWarrant(s, w, say);
  return out;
}

type Say = (text: string, tx?: string) => void;

/** Whether warrant `id` lists a violation of the guardian at `address`: it names an index of the warrant's own generation of shares. */
function violatedIn(s: Snapshot, address: string, id: number | null): boolean {
  const w = s.warrants.find((x) => x.id === id);
  const seats = s.generations?.find((x) => x.generation === (w?.warrant.generation ?? 1))?.guardians ?? s.guardians;
  return w?.violations.some((v) => seats.find((g) => g.index === v.guardian)?.address === address) ?? false;
}

/** One ledger has one close time, and a later ledger a later one, wherever the record dates it. */
function clocks(s: Snapshot, events: readonly EventJson[], say: Say): void {
  const dated = [
    ...events.map((e) => ({ ledger: e.ledger, at: seconds(e.closedAt), what: `its ${e.name} event`, tx: e.txHash })),
    ...s.txs.flatMap((t) => (t.closedAt === undefined ? [] : [{ ledger: t.ledger, at: seconds(t.closedAt), what: `transaction ${short(t.hash)}`, tx: t.hash }])),
    ...(s.refused?.read?.parts ?? []).map((p) => ({ ledger: p.ledger, at: seconds(p.closedAt), what: `refused part ${short(p.tx)}`, tx: p.tx })),
  ].sort((a, b) => a.ledger - b.ledger);
  for (const [k, b] of dated.entries()) {
    const a = dated[k - 1];
    if (a && (a.ledger === b.ledger ? a.at !== b.at : a.at > b.at)) say(`ledger ${a.ledger} closed at ${isoTime(a.at)} for ${a.what}, and ledger ${b.ledger} closed at ${isoTime(b.at)} for ${b.what}`, b.tx);
  }
}

const AUTHORITY_EVENTS = new Set(["authority_proposed", "authority_approval", "authority_active"]);

/** The dealer of a ceremony event took part in that round. */
function took(s: Snapshot, e: EventJson, round: "posted" | "shared", say: Say): void {
  const x = s.dkg.find((k) => k.epoch === e.topics[0]);
  if (x && !x[round].includes(Number(e.topics[1]))) say(`the key ceremony of epoch ${x.epoch} does not count guardian ${String(e.topics[1])}, and a ${e.name} event says that it took part`, e.txHash);
}

const WARRANT_EVENTS = new Set(["warrant_opened", "points_sealed", "warrant_vote", "warrant_approved", "warrant_rejected", "delivery_committed", "delivery_completed", "notice_extended", "warrant_late", "part_accepted", "scope_revealed", "delivery_published", "scope_violation", "item_checked", "point_checked"]);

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
      const [votes, by] = said === "Approved" ? [w.approvals, d.approvers] : [w.rejections, d.rejecters];
      // A third vote may come after the decision; two decide.
      if ((by as number[]).length < 2 || (by as number[]).some((x) => !votes.includes(x))) say(`counts the votes of guardians [${votes.join(",")}], and its ${e.name} event says [${(by as number[]).join(",")}]`);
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
    case "notice_extended": {
      const x = wj.extensions.find((y) => y.orderHash === d.order_hash && y.newNoticeAt === Number(d.new_notice_at) && y.previousNoticeAt === Number(d.previous_notice_at));
      if (!x) say(`has no extension from ${isoTime(Number(d.previous_notice_at))} to ${isoTime(Number(d.new_notice_at))} under order ${short(String(d.order_hash))}, and a notice_extended event says so`);
      else {
        if (!same(x.approvers, d.approvers as number[])) say(`has an extension approved by guardians [${x.approvers.join(",")}], and its notice_extended event says [${(d.approvers as number[]).join(",")}]`);
        if (x.recordedAt !== at) say(`has an extension of ${isoTime(x.recordedAt)}, and its notice_extended event is of ${isoTime(at)}`);
      }
      break;
    }
    case "warrant_late":
      if (w.lateFlaggedAt !== at) say(`${w.lateFlaggedAt === null ? "was never marked LATE" : `was marked LATE at ${isoTime(w.lateFlaggedAt)}`}, and its warrant_late event is of ${isoTime(at)}`);
      if (w.noticeAt !== Number(d.notice_at)) say(`has notice date ${isoTime(w.noticeAt)}, and its warrant_late event says ${isoTime(Number(d.notice_at))}`);
      break;
    case "part_accepted":
      if (checked && !checked.parts.some((x) => x.guardian === g && x.parts.some((p) => p.slot === d.slot))) say(`has no part of guardian ${g} for slot ${String(d.slot)}, and a part_accepted event says that the contract took it`);
      break;
    case "scope_revealed":
      if (!wj.scope) say("has no revealed scope, and it has a scope_revealed event");
      else if (wj.scope.revealedAt !== at) say(`had its scope revealed at ${isoTime(wj.scope.revealedAt)}, and its scope_revealed event is of ${isoTime(at)}`);
      if (wj.scope && wj.scope.items.length !== d.items) say(`has ${wj.scope.items.length} transfer(s) in its revealed scope, and its scope_revealed event says ${String(d.items)}`);
      break;
    case "delivery_published": {
      const items = wj.published.find((x) => x.guardian === g)?.items.length;
      if (items !== undefined && items !== d.items) say(`has ${items} item(s) in guardian ${g}'s published delivery, and its delivery_published event says ${String(d.items)}`);
      // A BadProof comes from a later challenge (item_checked), not from the publication.
      const found = wj.violations.filter((v) => v.guardian === g && v.kind !== "BadProof").length;
      if (found !== d.violations) say(`lists ${found} violation(s) in guardian ${g}'s published delivery, and its delivery_published event says ${String(d.violations)}`);
      break;
    }
    case "scope_violation": {
      const of = (d.event ?? {}) as { tx_hash?: unknown; event_index?: unknown };
      // An enum of the contract arrives as a list with its name.
      const kind = String(Array.isArray(d.kind) ? d.kind[0] : d.kind);
      const v = wj.violations.find((x) => x.guardian === g && x.slot === d.slot && x.kind === kind);
      if (!v) say(`does not list the violation that a scope_violation event gives guardian ${g}, slot ${String(d.slot)} (${kind})`);
      else if (v.recordedAt !== at || v.event.txHash !== of.tx_hash || v.event.eventIndex !== of.event_index) say(`lists the violation of guardian ${g}, slot ${v.slot}, at ${isoTime(v.recordedAt)} for transfer ${short(v.event.txHash)}#${v.event.eventIndex}, and its scope_violation event is of ${isoTime(at)} for ${short(String(of.tx_hash))}#${String(of.event_index)}`);
      break;
    }
    case "item_checked":
      if (wj.violations.some((v) => v.guardian === g && v.slot === d.slot && v.kind === "BadProof") === d.valid) say(`${d.valid === true ? "lists" : "does not list"} a BadProof of guardian ${g}, slot ${String(d.slot)}, and its item_checked event says that the proof is ${d.valid === true ? "right" : "wrong"}`);
      break;
    case "point_checked":
      if (checked && checked.faults.some((f) => f.slot === d.slot) === d.valid) say(`${d.valid === true ? "records blinded point" : "does not record blinded point"} ${String(d.slot)} as wrong, and its point_checked event says it is ${d.valid === true ? "right" : "wrong"}`);
      else {
        const f = d.valid === true ? undefined : checked?.faults.find((x) => x.slot === d.slot);
        if (f && f.recordedAt !== at) say(`records blinded point ${f.slot} as wrong at ${isoTime(f.recordedAt)}, and its point_checked event is of ${isoTime(at)}`);
      }
      break;
  }
}

/** The facts of one warrant that its own state gives twice. */
function stateOfWarrant(s: Snapshot, wj: WarrantJson, tell: Say): void {
  const { warrant: w, status: st, scope } = wj;
  const say = (text: string) => tell(`warrant ${wj.id} ${text}`);
  const lists = (["approvals", "rejections", "delivered", "published"] as const).filter((k) => !same(w[k], st[k]));
  if (lists.length > 0) say(`and its status() differ on ${lists.join(", ")}`);
  if (w.decision !== st.decision) say(`is ${w.decision}, and its status() says ${st.decision}`);
  if (w.noticeAt !== st.noticeAt) say(`has notice date ${isoTime(w.noticeAt)}, and its status() says ${isoTime(st.noticeAt)}`);
  if (st.id !== wj.id) say(`has the status() of warrant ${st.id}`);
  if (w.sunsetAt !== st.sunsetAt) say("and its status() differ on the sunset date");
  if (st.violations !== wj.violations.length) say(`lists ${wj.violations.length} violation(s), and its status() counts ${st.violations} violations`);
  if (st.extensions !== wj.extensions.length) say(`lists ${wj.extensions.length} extension(s), and its status() counts ${st.extensions}`);
  if (!same(st.unpublished, w.delivered.filter((g) => !w.published.includes(g)))) say(`has deliveries of [${w.delivered.join(",")}] and published ones of [${w.published.join(",")}], and its status() says that [${st.unpublished.join(",")}] are not published`);
  const after = s.profile.publicTrail ? w.noticeAt + s.profile.grace : null;
  if (st.lateAfter !== after) say(`is late after ${after === null ? "no date" : isoTime(after)} by its notice date and the profile's grace, and its status() says ${st.lateAfter === null ? "none" : isoTime(st.lateAfter)}`);
  if (w.lateFlaggedAt !== null && after !== null && w.lateFlaggedAt <= after) say(`was marked LATE at ${isoTime(w.lateFlaggedAt)}, and it was late after ${isoTime(after)} only`);
  if (s.dkg.length > 0 && s.dkg.find((x) => x.epoch === w.epoch)?.phase !== "Confirmed") say(`is of epoch ${w.epoch}, and no key ceremony of that epoch made a key`);
  if (s.generations && s.generations.length > 0 && !s.generations.some((x) => x.generation === (w.generation ?? 1))) say(`is of generation ${w.generation ?? 1} of the shares, which the record does not have`);
  if (!scope && w.revealedAt !== null) say(`was revealed at ${isoTime(w.revealedAt)}, and it has no revealed scope`);
  if (!scope) return;
  if (w.revealedAt !== null && w.revealedAt !== scope.revealedAt) say(`was revealed at ${isoTime(w.revealedAt)}, and its scope at ${isoTime(scope.revealedAt)}`);
  // warrantChecks compares the scope of an approved warrant; one never approved can be revealed too.
  if (w.decision !== "Approved" && toHex(scopeHash(scope.items.map(scopeItemOf), unhex(scope.salt))) !== w.scopeHash) say(`has a revealed scope (${scope.items.map((x) => short(eventKey(x.event))).join(", ")}) that does not hash to its scope_hash`);
}

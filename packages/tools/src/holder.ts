/**
 * The holder's question: did a warrant name a transfer of my account?
 *
 * A warrant commits to its scope as a hash and reveals it at the notice
 * date. A revealed scope lists transfers by transaction hash and event
 * index; the token's transfer event of that transaction names the sender and
 * the receiver in the clear (only the amount is encrypted). So the answer is
 * a join the public data already allows: revealed scope item, to the
 * transfer event read from the token, to its two accounts.
 *
 * What it cannot say is said apart, never as a no: a scope still sealed, a
 * scope of a refused or expired warrant that nobody revealed, and a revealed
 * scope whose transfer event could not be read. Works on a snapshot
 * (snapshot.ts), so the same code answers from the live chain, from a
 * recorded file and in the page (site/src/holder.ts). Pure: no network, no
 * Node API.
 */

import { NONE_LISTED, authorityFaults, partialOf, refusedGaps, type AuthorityFault } from "./checked-checks.js";
import { refusedPartsOf } from "./checks.js";
import { eventKey, type Snapshot, type WarrantJson } from "./snapshot.js";

export type HolderRole = "sender" | "receiver" | "sender and receiver";

/** A guardian seat as it was held when the warrant was opened (its generation of shares). */
export interface HolderGuardian {
  index: number;
  address: string | null;
  label: string | null;
}

export interface HolderTransfer {
  txHash: string;
  eventIndex: number;
  ledger: number;
  role: HolderRole;
  from: string;
  to: string;
  /** What the record calls the other account, when it names it. */
  counterpartLabel: string | null;
  /** The transfer's R_e is the one the scope committed to (npm run verify checks the same). */
  rEMatches: boolean;
}

export interface HolderViolation {
  guardian: number;
  kind: string;
  slot: number;
  recordedAt: number;
}

/** A part a guardian sent on this warrant that the contract refused: in a failed transaction, public, and not in the contract. */
export interface HolderRefusedPart {
  guardian: number | null;
  slot: number | null;
  tx: string;
  /** It was the right part for its slot, refused for another reason. */
  right: boolean;
  /** The contract holds that part too, but nothing shows it took it before this refusal: the authority had it sooner. */
  takenLater: boolean;
}

/** A warrant whose revealed scope names a transfer of the account. */
export interface HolderWarrant {
  id: number;
  state: string;
  authority: string;
  authorityLabel: string | null;
  openedAt: number;
  noticeAt: number;
  originalNoticeAt: number;
  revealedAt: number;
  /** Transfers in the revealed scope, and how many of them could not be read. */
  scopeItems: number;
  unreadItems: number;
  transfers: HolderTransfer[];
  approvals: HolderGuardian[];
  rejections: HolderGuardian[];
  delivered: HolderGuardian[];
  published: HolderGuardian[];
  /** Checked warrant: gave some but not all of its parts. */
  partial: HolderGuardian[];
  /** Checked warrant with parts on chain: public from the moment they were posted, whatever happened at the notice date. */
  partsPublic: boolean;
  /** When LATE was recorded, or null; `late` is also true for a warrant whose state is Late. */
  lateFlaggedAt: number | null;
  late: boolean;
  /** What guardians did, as the contract recorded it. */
  violations: HolderViolation[];
  /** Checked warrant: the parts the contract refused, which no violation records. Left out: a right part the contract had by then. Null: not looked for. */
  refusedParts: HolderRefusedPart[] | null;
  /** Checked warrant: what is said when there is no refused part to list; null when there is one, or when refusedGaps says why not. */
  refusedNone: string | null;
  /** Checked warrant: why the search for refused parts was not a whole one (Horizon away, a transaction that cannot be laid to the guardian). */
  refusedGaps: { text: string; tx?: string }[];
  /** Checked warrant: blinded points the authority published that its revealed scope does not give. */
  authorityFaults: AuthorityFault[];
}

/** A warrant whose scope is not public: the lookup cannot tell whom it names. */
export interface HolderSealed {
  id: number;
  state: string;
  /** before-notice: sealed until its notice date; after-notice: the date passed and nobody revealed it; refused, expired: not approved, and not revealed. */
  why: "before-notice" | "after-notice" | "refused" | "expired";
  authority: string;
  openedAt: number;
  noticeAt: number;
  delivered: number[];
}

/** A revealed scope that does not name the account in what was read, with transfers that were not read. */
export interface HolderUnread {
  id: number;
  state: string;
  items: number;
  /** "txhash#index" of each transfer that could not be read. */
  missing: string[];
}

export interface HolderAnswer {
  account: string;
  contract: string;
  token: string;
  ledger: number;
  ledgerTime: number;
  takenAt: string;
  /** Every warrant of the instance, and how many have a revealed scope. */
  warrants: number;
  revealed: number;
  named: HolderWarrant[];
  sealed: HolderSealed[];
  unread: HolderUnread[];
  /** Ids of the warrants whose revealed scope was read in full and does not name the account. */
  notNamed: number[];
}

/** The seats of the generation of shares a warrant was opened in, with the labels the record gives those addresses. */
function seats(s: Snapshot, w: WarrantJson): (index: number) => HolderGuardian {
  const generation = s.generations?.find((g) => g.generation === (w.warrant.generation ?? 1));
  const list = s.generations ? (generation?.guardians ?? []) : s.guardians;
  const labels = new Map<string, string>();
  for (const g of [...s.guardians, ...list]) if (g.label) labels.set(g.address, g.label);
  return (index) => {
    const g = list.find((x) => x.index === index);
    return { index, address: g?.address ?? null, label: g ? (labels.get(g.address) ?? null) : null };
  };
}

function sealedWhy(s: Snapshot, w: WarrantJson): HolderSealed["why"] {
  if (w.status.state === "Rejected") return "refused";
  if (w.status.state === "Expired") return "expired";
  return s.ledgerTime < w.warrant.noticeAt ? "before-notice" : "after-notice";
}

export function holderLookup(s: Snapshot, account: string): HolderAnswer {
  const a: HolderAnswer = { account, contract: s.contract, token: s.token, ledger: s.ledger, ledgerTime: s.ledgerTime, takenAt: s.takenAt, warrants: s.warrants.length, revealed: 0, named: [], sealed: [], unread: [], notNamed: [] };
  const transfers = new Map(s.transfers.map((t) => [eventKey(t.event), t]));
  const authorityLabel = (address: string): string | null => s.authorities.find((x) => x.address === address)?.label ?? s.labels?.[address] ?? null;
  for (const w of s.warrants) {
    if (!w.scope) {
      a.sealed.push({ id: w.id, state: w.status.state, why: sealedWhy(s, w), authority: w.warrant.authority, openedAt: w.warrant.openedAt, noticeAt: w.warrant.noticeAt, delivered: [...w.warrant.delivered] });
      continue;
    }
    a.revealed += 1;
    const mine: HolderTransfer[] = [];
    const missing: string[] = [];
    for (const item of w.scope.items) {
      const t = transfers.get(eventKey(item.event));
      if (!t) {
        missing.push(eventKey(item.event));
        continue;
      }
      const { from, to } = t.transfer;
      if (from !== account && to !== account) continue;
      const role: HolderRole = from === account && to === account ? "sender and receiver" : from === account ? "sender" : "receiver";
      mine.push({ txHash: item.event.txHash, eventIndex: item.event.eventIndex, ledger: t.ledger, role, from, to, counterpartLabel: s.labels?.[from === account ? to : from] ?? null, rEMatches: t.transfer.rE === item.rE });
    }
    if (mine.length === 0) {
      if (missing.length > 0) a.unread.push({ id: w.id, state: w.status.state, items: w.scope.items.length, missing });
      else a.notNamed.push(w.id);
      continue;
    }
    const seat = seats(s, w);
    a.named.push({
      id: w.id,
      state: w.status.state,
      authority: w.warrant.authority,
      authorityLabel: authorityLabel(w.warrant.authority),
      openedAt: w.warrant.openedAt,
      noticeAt: w.warrant.noticeAt,
      originalNoticeAt: w.warrant.originalNoticeAt,
      revealedAt: w.scope.revealedAt,
      scopeItems: w.scope.items.length,
      unreadItems: missing.length,
      transfers: mine,
      approvals: w.warrant.approvals.map(seat),
      rejections: w.warrant.rejections.map(seat),
      delivered: w.warrant.delivered.map(seat),
      published: w.warrant.published.map(seat),
      partial: partialOf(w).map(seat),
      partsPublic: w.checked?.parts.some((d) => d.parts.length > 0) ?? false,
      lateFlaggedAt: w.warrant.lateFlaggedAt,
      late: w.warrant.lateFlaggedAt !== null || w.status.state === "Late",
      violations: w.violations.map((v) => ({ guardian: v.guardian, kind: v.kind, slot: v.slot, recordedAt: v.recordedAt })),
      refusedParts: s.refused?.read ? refusedPartsOf(s, w).filter((r) => !(r.right && r.again)).map((r) => ({ guardian: r.seat, slot: r.part.slot, tx: r.part.tx, right: r.right, takenLater: r.right && r.taken !== null })) : null,
      refusedNone: w.checked ? noneText(s, w) : null,
      refusedGaps: w.checked ? refusedGaps(s, w.id) : [],
      authorityFaults: authorityFaults(w),
    });
  }
  return a;
}

// ---------------------------------------------------------------- words

export const utc = (t: number): string => new Date(t * 1000).toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
export const shortAccount = (a: string): string => (a.length > 16 ? `${a.slice(0, 8)}...${a.slice(-6)}` : a);
const and = (xs: (number | string)[]): string => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

const seatText = (g: HolderGuardian): string => `${g.index}${g.label ? ` (${g.label})` : g.address ? ` (${shortAccount(g.address)})` : ""}`;
/** "guardians 1 (Sec.Esp) and 2 (kristen)", or "no guardian". */
export const guardiansText = (gs: HolderGuardian[]): string => (gs.length === 0 ? "no guardian" : `${plural(gs.length, "guardian", "guardians")} ${and(gs.map(seatText))}`);

/** The headline: which warrants name the account, or that no revealed scope does. */
export function namedSentence(a: Pick<HolderAnswer, "named" | "revealed" | "notNamed">): string {
  if (a.named.length > 0) return `${a.named.length} ${plural(a.named.length, "warrant names", "warrants name")} a transfer of this account: ${plural(a.named.length, "warrant", "warrants")} ${and(a.named.map((w) => w.id))}`;
  if (a.revealed === 0) return "No scope has been revealed on this instance, so this lookup has nothing to answer from";
  if (a.notNamed.length === 0) return "No revealed scope could be read in full, so this lookup has no answer for this account";
  return `No warrant with a revealed scope names a transfer of this account (${a.notNamed.length} revealed ${plural(a.notNamed.length, "scope was", "scopes were")} read in full)`;
}

const CANNOT = (n: number, tense: "name" | "named"): string =>
  `this lookup cannot tell whether ${plural(n, "it", "they")} ${tense === "named" ? "named" : plural(n, "names", "name")} this account`;

/** One sentence per kind of sealed scope: what is known, and that the lookup cannot tell. */
export function sealedSentences(sealed: Pick<HolderSealed, "why">[]): string[] {
  const count = (why: HolderSealed["why"]) => sealed.filter((x) => x.why === why).length;
  const out: string[] = [];
  const before = count("before-notice");
  if (before) out.push(`${before} ${plural(before, "warrant is still sealed until its notice date", "warrants are still sealed until their notice date")}; ${CANNOT(before, "name")}`);
  const after = count("after-notice");
  if (after) out.push(`${after} ${plural(after, "warrant is past its notice date and its scope has not been revealed", "warrants are past their notice date and their scopes have not been revealed")}; ${CANNOT(after, "name")}`);
  const refused = count("refused");
  if (refused) out.push(`${refused} ${plural(refused, "warrant was refused and its scope was not revealed", "warrants were refused and their scopes were not revealed")}; ${CANNOT(refused, "named")}`);
  const expired = count("expired");
  if (expired) out.push(`${expired} ${plural(expired, "warrant expired without approval and its scope was not revealed", "warrants expired without approval and their scopes were not revealed")}; ${CANNOT(expired, "named")}`);
  return out;
}

export function unreadSentence(u: HolderUnread): string {
  const n = u.missing.length;
  const what = u.items === 1 ? "the transfer it names" : `${n} of the ${u.items} transfers it names`;
  return `warrant ${u.id}: its scope is revealed, but ${what} could not be read; this lookup cannot tell whether ${plural(n, "it involves", "they involve")} this account`;
}

/** What this account was in a transfer the warrant names, and who was on the other side. */
export function transferSentence(t: HolderTransfer): string {
  const other = (address: string) => `${address}${t.counterpartLabel ? ` (${t.counterpartLabel})` : ""}`;
  if (t.role === "sender and receiver") return "this account is the sender and the receiver";
  return t.role === "sender" ? `this account is the sender; the receiver is ${other(t.to)}` : `this account is the receiver; the sender is ${other(t.from)}`;
}

export const R_E_CAUTION = "the R_e in the scope is not this transfer's: npm run verify reports it";

export function lateText(w: Pick<HolderWarrant, "late" | "lateFlaggedAt" | "partsPublic">): string {
  if (!w.late) return "no LATE recorded";
  const what = `the scope was not revealed by the notice date plus its grace${w.partsPublic ? "; the guardians' parts had been public since they were posted" : ""}`;
  return w.lateFlaggedAt !== null ? `LATE recorded on ${utc(w.lateFlaggedAt)}: ${what}` : `LATE: ${what}`;
}

export function deliveredText(w: Pick<HolderWarrant, "delivered" | "published" | "partial">): string {
  const some = w.partial.length > 0 ? `${guardiansText(w.partial)} gave only some parts, public since they were posted: with another guardian's parts they may be enough to open a transfer` : "";
  if (w.delivered.length === 0) return some || "no guardian: nothing can be opened";
  const enough = w.delivered.length >= 2 ? "two deliveries are enough for the authority to open the amount of each transfer the warrant names" : "one delivery alone opens nothing";
  return `${guardiansText(w.delivered)}; ${enough}; published by ${guardiansText(w.published)}${some ? `; ${some}` : ""}`;
}

/** A false blinded point in words: whose fault it is, and whether the contract recorded it. */
export function authorityFaultText(f: AuthorityFault): string {
  const given = f.guardians.length === 0 ? "no guardian gave a part for it" : `${plural(f.guardians.length, "guardian", "guardians")} ${and(f.guardians)} had given a part for it`;
  return `by the authority: blinded point ${f.slot} stands for something its revealed scope does not name; ${f.recordedAt === null ? "the contract has not been asked to record it yet (challenge_point)" : `recorded by the contract on ${utc(f.recordedAt)}, ${given}`}`;
}

/** A refused part in words. The transaction is told apart, so that the page can link it. */
export function refusedPartText(r: HolderRefusedPart): string {
  const who = r.guardian === null ? "a former or later guardian" : `guardian ${r.guardian}`;
  return `${who} sent ${r.right ? "its" : "a"} part${r.slot === null ? "" : ` for slot ${r.slot}`}, which the contract refused${r.takenLater ? " before it took one for that slot, or at a time not known here; no" : `${r.right ? " (no vote, or too late)" : ""}; the contract kept nothing, no`} violation was recorded, and the authority can read it in the failed transaction`;
}

/** Said instead of a list of refused parts by a reading that never looked for them: it is no sign that there were none. */
const NOT_RECORDED = "not recorded: this reading did not look for parts the contract refused, so it does not say whether there were any";

function noneText(s: Snapshot, w: WarrantJson): string | null {
  if (!s.refused) return NOT_RECORDED;
  if (refusedGaps(s, w.id).length > 0) return null;
  const found = refusedPartsOf(s, w);
  if (found.length === 0) return NONE_LISTED;
  return found.every((r) => r.right && r.again) ? "Horizon lists refused parts for this warrant, each a repetition of one the contract had already" : null;
}

/** The answer as plain lines, for the terminal. */
export function holderLines(a: HolderAnswer): string[] {
  const out: string[] = [`${namedSentence(a)}.`];
  const row = (k: string, v: string) => `  ${k.padEnd(11)}${v}`;
  for (const w of a.named) {
    out.push("", `Warrant ${w.id}: ${w.state}`);
    for (const t of w.transfers) {
      out.push(row("transfer", `${t.txHash}#${t.eventIndex}, ledger ${t.ledger}`));
      out.push(row("", transferSentence(t)));
      if (!t.rEMatches) out.push(row("", `caution, ${R_E_CAUTION}`));
    }
    out.push(row("authority", `${w.authorityLabel ? `${w.authorityLabel}, ` : ""}${w.authority}`));
    out.push(row("opened", utc(w.openedAt)));
    out.push(row("notice", `${utc(w.noticeAt)}${w.originalNoticeAt !== w.noticeAt ? ` (first set to ${utc(w.originalNoticeAt)})` : ""}`));
    out.push(row("revealed", `${utc(w.revealedAt)}, ${w.scopeItems} ${plural(w.scopeItems, "transfer", "transfers")} in the scope${w.unreadItems ? `, ${w.unreadItems} of them not read` : ""}`));
    out.push(row("approved", guardiansText(w.approvals)));
    if (w.rejections.length) out.push(row("refused", guardiansText(w.rejections)));
    out.push(row("delivered", deliveredText(w)));
    out.push(row("late", lateText(w)));
    const violations = [...w.authorityFaults.map(authorityFaultText), ...w.violations.map((v) => `${v.kind} by guardian ${v.guardian} (item ${v.slot}), recorded on ${utc(v.recordedAt)}`)];
    out.push(row("violations", violations.join("; ") || "none recorded"));
    for (const r of w.refusedParts ?? []) out.push(row("not kept", `${refusedPartText(r)} ${r.tx}`));
    if (w.refusedNone !== null) out.push(row("not kept", w.refusedNone));
    for (const g of w.refusedGaps) out.push(row("SKIP", `${g.text}${g.tx ? ` ${g.tx}` : ""}`));
  }
  const sealed = sealedSentences(a.sealed);
  if (sealed.length || a.unread.length) out.push("");
  for (const line of sealed) out.push(`${line}.`);
  for (const x of a.sealed) out.push(`  warrant ${x.id}: ${x.state}, notice date ${utc(x.noticeAt)}, ${x.delivered.length === 0 ? "no delivery" : `delivered by ${plural(x.delivered.length, "guardian", "guardians")} ${and(x.delivered)}`}`);
  for (const u of a.unread) out.push(`${unreadSentence(u)}.`);
  return out;
}

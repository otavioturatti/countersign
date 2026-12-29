/**
 * npm run tamper: if someone alters a published record, does the verifier notice?
 *
 *   npm run tamper                       each recorded instance of reference/*-snapshot.json and the recorded demo
 *                                        (fixtures/demo/snapshot.json), altered one fact at a time
 *   npm run tamper -- --snapshot <file>  the same for one recorded snapshot
 *   npm run tamper -- --json             the results as JSON
 *
 * The kinds of change are a chosen list (CHANGES below), not every field of a record: a change of another kind may
 * pass. For each kind it writes an altered copy of the record to a temporary folder, runs npm run verify --
 * --snapshot on the copy (with --evidence when the repository has an evidence package of that instance, which gives
 * the opened amount), and reports what verify said. The untouched record is the control: it must pass. The changes
 * a file alone cannot show are listed apart, with the reason. No network, no key, no transaction; the records are
 * only read. Changes are fixed, not random: two runs give the same result.
 *
 * A change counts as caught only when a check of verify fails on it. A verifier that stops on an error has caught
 * nothing: that is counted apart, as crashed.
 *
 * Exit code 0 when every untouched record passes, every change tried that the file can contradict makes verify exit 1 and
 * none crashes it; 1 otherwise; 2 on bad usage or an unreadable file.
 */

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { errorMessage } from "@warrant/chain";

import type { Evidence } from "./checks.js";
import { readEvidence } from "./evidence.js";
import { REPO_ROOT } from "./infra.js";
import { parseSnapshot, type EventJson, type Snapshot, type WarrantJson } from "./snapshot.js";
import { bold, dim, green, red, yellow, type Sink } from "./ui.js";
import { readLine } from "./usage.js";
import { liveDeps, parseVerifyArgs, runVerify } from "./verify.js";

/** A record under test: a parsed copy to alter, and the evidence package of its instance when there is one. */
export interface Copy {
  s: Snapshot;
  ev: Evidence | null;
}

export interface Change {
  id: string;
  /** What is altered, in words. */
  what: string;
  /** Why the file alone cannot show it; absent: verify must fail on it. */
  beyond?: string;
  /** Alters the copy; false when the record has no such fact. */
  apply: (c: Copy) => boolean;
}

// ---------------------------------------------------------------- the changes

/** Another hash or scalar: the last hex digit differs. */
const nudge = (h: string): string => h.slice(0, -1) + (h.endsWith("0") ? "1" : "0");
/** Runs `f` on the value when there is one. */
const on = <T>(x: T | null | undefined, f: (x: T) => void): boolean => {
  if (x === null || x === undefined) return false;
  f(x);
  return true;
};
const approved = (s: Snapshot): WarrantJson | undefined => s.warrants.find((w) => w.warrant.decision === "Approved" && w.scope !== null);
const rejected = (s: Snapshot): WarrantJson | undefined => s.warrants.find((w) => w.warrant.decision === "Rejected");
/** A guardian that is not among the votes; undefined when all three voted. */
const outsider = (votes: readonly number[]): number | undefined => [1, 2, 3].find((g) => !votes.includes(g));
/** Lays the first of these votes to a guardian that did not cast one; false when there is none. */
const swapVoter = (votes: number[] | undefined): boolean => on(votes?.length ? outsider(votes) : undefined, (g) => (votes![0] = g));
const late = (s: Snapshot): WarrantJson | undefined => s.warrants.find((w) => w.warrant.lateFlaggedAt !== null);
const violated = (s: Snapshot): WarrantJson | undefined => s.warrants.find((w) => w.violations.length > 0);
const eventOf = (s: Snapshot, name: string, topic?: unknown): EventJson | undefined => s.events.find((e) => e.name === name && (topic === undefined || e.topics[0] === topic));
const data = (e: EventJson): Record<string, unknown> => e.data as Record<string, unknown>;

/**
 * The kinds of change tried, one fact at a time: a chosen list, not every field of a record. A point is replaced by another valid point of the same record, never
 * by bytes that do not decode: the copy has to look right.
 */
export const CHANGES: Change[] = [
  // Setup.
  { id: "contract", what: "the contract's address", apply: ({ s }) => on(s.tokenWiring?.verifier, (v) => (s.contract = v)) },
  { id: "code", what: "the hash of the contract's code", apply: ({ s }) => on(s.wasmSha256, (h) => (s.wasmSha256 = nudge(h))) },
  { id: "token-code", what: "the hash of the token's code", apply: ({ s }) => {
      const t = s.tokenWiring?.token;
      return on(t && "sha256" in t ? t : undefined, (x) => (x.sha256 = nudge(x.sha256)));
    } },
  { id: "guardian", what: "a guardian replaced by another account", apply: ({ s }) => on(s.guardians[0], (g) => (g.address = s.authorities[0]!.address)) },
  { id: "dealing", what: "a guardian's commitment in the key ceremony", apply: ({ s }) => on(s.dkg.at(-1)?.dealings[0], (d) => ([d.a0, d.a1] = [d.a1, d.a0])) },
  { id: "possession-proof", what: "a guardian's proof in the key ceremony", apply: ({ s }) => on(s.dkg.at(-1)?.dealings[0], (d) => (d.pok = nudge(d.pok))) },
  { id: "group-key", what: "the group key", apply: ({ s }) => on(s.groupKey, (g) => (g.key = g.verification[0]!)) },
  { id: "verification-key", what: "a guardian's public share of the key", apply: ({ s }) => on(s.groupKey, (g) => (g.verification[0] = g.verification[1]!)) },
  { id: "registry-key", what: "the key in the registry", apply: ({ s }) => on(s.groupKey, (g) => (s.registryKey = g.verification[0]!)) },
  { id: "authority-key", what: "the authority's key", apply: ({ s }) => on(s.authorities[0], (a) => (a.key = s.groupKey!.key)) },
  { id: "ceremony-round", what: "who took part in the key ceremony's first round", apply: ({ s }) => on(s.dkg.at(-1), (d) => void d.posted.pop()) },
  { id: "confirmation", what: "who confirmed the key", apply: ({ s }) => on(s.dkg.at(-1), (d) => void d.confirmed.pop()) },
  { id: "authority-state", what: "the authority's registration, active to pending", apply: ({ s }) => on(s.authorities.find((a) => a.state === "Active"), (a) => (a.state = "Pending")) },
  { id: "authority-approvers", what: "who endorsed the authority", apply: ({ s }) => swapVoter(s.authorities.find((a) => a.state === "Active")?.approvals) },
  { id: "authority-approvers-removed", what: "the endorsements of the authority removed", apply: ({ s }) => on(s.authorities.find((a) => a.state === "Active"), (a) => (a.approvals = [])) },
  { id: "rotated", what: "whether the registry had a key before", apply: ({ s }) => on(s.groupKey, (g) => (g.rotated = !g.rotated)) },
  { id: "key-date", what: "the date the key was made", apply: ({ s }) => on(s.generations?.[0], (g) => (g.startedAt -= 60)) },
  { id: "deploy-tx", what: "the transaction that deployed the contract", apply: ({ s }) => (s.txs.length === 0 ? false : on(s.deployTx, (h) => (s.deployTx = nudge(h)))) },
  { id: "taken-at", what: "the date the record was taken", apply: ({ s }) => on(s.takenAt, (t) => (s.takenAt = new Date(Date.parse(t) - 86_400_000).toISOString())) },
  // The warrant and its votes.
  { id: "vote-changed", what: "an approval laid to another guardian", apply: ({ s }) => swapVoter(approved(s)?.warrant.approvals) },
  { id: "vote-removed", what: "an approval removed", apply: ({ s }) => on(approved(s), ({ warrant: w }) => void w.approvals.pop()) },
  { id: "rejection-changed", what: "a rejection laid to another guardian", apply: ({ s }) => swapVoter(rejected(s)?.warrant.rejections) },
  { id: "decision", what: "the decision, approved to rejected", apply: ({ s }) => on(approved(s), ({ warrant: w }) => (w.decision = "Rejected")) },
  { id: "state", what: "the final state", apply: ({ s }) => on(approved(s), (w) => (w.status.state = "Revealed")) },
  { id: "opened-at", what: "the date the warrant was opened", apply: ({ s }) => on(approved(s), ({ warrant: w }) => (w.openedAt -= 60)) },
  { id: "expires-at", what: "the warrant's deadline for deliveries", apply: ({ s }) => on(approved(s), ({ warrant: w }) => (w.expiresAt += 5)) },
  { id: "notice-at", what: "the notice date", apply: ({ s }) => on(approved(s), ({ warrant: w }) => (w.noticeAt -= 5)) },
  { id: "extension", what: "the date an extension moved the notice to", apply: ({ s }) => on(s.warrants.find((w) => w.extensions.length > 0)?.extensions[0], (x) => (x.newNoticeAt -= 5)) },
  { id: "late-removed", what: "the LATE mark removed", apply: ({ s }) => on(late(s), ({ warrant: w }) => (w.lateFlaggedAt = null)) },
  { id: "late-date", what: "the date of the LATE mark", apply: ({ s }) => on(late(s), ({ warrant: w }) => (w.lateFlaggedAt! -= 60)) },
  { id: "late-after", what: "the date after which the warrant is late", apply: ({ s }) => on(s.warrants.find((w) => w.status.lateAfter !== null), (w) => (w.status.lateAfter! += 60)) },
  { id: "extension-approvers", what: "who approved an extension", apply: ({ s }) => swapVoter(s.warrants.find((w) => w.extensions.length > 0)?.extensions[0]!.approvers) },
  { id: "extension-date", what: "the date an extension was approved", apply: ({ s }) => on(s.warrants.find((w) => w.extensions.length > 0)?.extensions[0], (x) => (x.recordedAt -= 60)) },
  { id: "warrant-epoch", what: "the key ceremony a warrant belongs to", apply: ({ s }) => on(approved(s), ({ warrant: w }) => (w.epoch += 1)) },
  { id: "warrant-removed", what: "a whole warrant removed", apply: ({ s }) => on(s.warrants.at(-1), () => void s.warrants.pop()) },
  { id: "warrant-authority", what: "the authority that asked", apply: ({ s }) => on(approved(s), ({ warrant: w }) => (w.authority = s.guardians[0]!.address)) },
  // The order and the scope.
  { id: "order-text", what: "a word of the order's text", apply: ({ s }) => on(s.warrants.find((w) => w.legalText !== undefined), (w) => (w.legalText = `${w.legalText!.slice(0, -1)}${w.legalText!.endsWith("x") ? "y" : "x"}`)) },
  { id: "order-salt", what: "the salt of the order's text", apply: ({ s }) => on(s.warrants.find((w) => w.legalSalt !== undefined), (w) => (w.legalSalt = nudge(w.legalSalt!))) },
  { id: "order-commitment", what: "the commitment to the order's text", apply: ({ s }) => on(approved(s), ({ warrant: w }) => (w.legalBasisHash = nudge(w.legalBasisHash))) },
  { id: "sealed-commitment", what: "the commitment to a rejected order, its text sealed", apply: ({ s }) => on(rejected(s), ({ warrant: w }) => (w.legalBasisHash = nudge(w.legalBasisHash))) },
  { id: "scope-commitment", what: "the commitment to the warrant's transfers", apply: ({ s }) => on(approved(s), ({ warrant: w }) => (w.scopeHash = nudge(w.scopeHash))) },
  { id: "scope-item", what: "a transfer removed from the revealed list", apply: ({ s }) => on(approved(s)?.scope, (x) => void x.items.pop()) },
  { id: "scope-tx", what: "the transaction hash of a transfer in that list", apply: ({ s }) => on(approved(s)?.scope?.items[0], (x) => (x.event.txHash = nudge(x.event.txHash))) },
  { id: "scope-salt", what: "the salt of that list", apply: ({ s }) => on(approved(s)?.scope, (x) => (x.salt = nudge(x.salt))) },
  { id: "rejected-scope", what: "a transfer in the revealed list of a rejected warrant", apply: ({ s }) => on(rejected(s)?.scope?.items[0], (x) => (x.event.txHash = nudge(x.event.txHash))) },
  { id: "revealed-at", what: "the date the list was revealed", apply: ({ s }) => on(approved(s)?.scope, (x) => (x.revealedAt += 5)) },
  { id: "transfer-point", what: "the point of a transfer on chain", apply: ({ s }) => on(approved(s), (w) => on(s.transfers.find((t) => t.event.txHash === w.scope!.items[0]!.event.txHash), (t) => (t.transfer.rE = s.groupKey!.key))) },
  { id: "transfer-ledger", what: "the ledger of a transfer", apply: ({ s }) => on(s.transfers[0], (t) => (t.ledger += 1)) },
  // Deliveries.
  {
    id: "part",
    what: "a guardian's part of a delivery",
    apply: ({ s }) => {
      const w = approved(s);
      return on(w?.checked?.parts[0]?.parts[0] ?? w?.published[0]?.items[0], (p) => ([p.u, p.v] = [p.v, p.u]));
    },
  },
  {
    id: "part-proof",
    what: "the proof of a guardian's part",
    apply: ({ s }) => {
      const w = approved(s);
      return on(w?.checked?.parts[0]?.parts[0] ?? w?.published[0]?.items[0], (p) => (p.proof = nudge(p.proof)));
    },
  },
  { id: "blinded-point", what: "a blinded point of a checked warrant", apply: ({ s }) => on(approved(s)?.checked, (c) => (c.points[0] = c.points[1]!)) },
  { id: "delivery-removed", what: "a guardian's delivery removed", apply: ({ s }) => on(approved(s), (w) => void (w.checked ? w.checked.parts.pop() : w.deliveries.pop())) },
  {
    id: "delivery-date",
    what: "the date of a delivery",
    apply: ({ s }) => {
      const w = approved(s);
      if (w?.checked) return on(w.checked.parts[0], (p) => (p.completedAt = p.completedAt! - 5));
      return on(w?.deliveries[0], (d) => (d.deliveredAt -= 5));
    },
  },
  // Violations.
  { id: "violation-added", what: "a violation the contract did not record", apply: ({ s }) => on(approved(s), (w) => void w.violations.push({ guardian: w.warrant.approvals[0]!, kind: "OutOfScope", event: { txHash: "00".repeat(32), eventIndex: 0 }, slot: 0, recordedAt: w.scope!.revealedAt })) },
  { id: "violation-removed", what: "a recorded violation removed", apply: ({ s }) => on(violated(s), (w) => void w.violations.pop()) },
  { id: "violation-kind", what: "the kind of a recorded violation", apply: ({ s }) => on(violated(s)?.violations[0], (v) => (v.kind = v.kind === "BadProof" ? "WrongPoint" : "BadProof")) },
  { id: "violation-date", what: "the date of a recorded violation", apply: ({ s }) => on(violated(s)?.violations[0], (v) => (v.recordedAt -= 60)) },
  { id: "violation-count", what: "the count of violations in the warrant's status", apply: ({ s }) => on(violated(s), (w) => (w.status.violations = 0)) },
  { id: "suspended-in", what: "the warrant a guardian was suspended in", apply: ({ s }) => on(s.guardians.find((g) => g.suspended), (g) => (g.suspendedIn = 7)) },
  { id: "suspension", what: "the suspension of a violator lifted", apply: ({ s }) => on(s.guardians.find((g) => g.suspended), (g) => (g.suspended = false)) },
  { id: "suspended-added", what: "a guardian shown as suspended that is not", apply: ({ s }) => on(s.guardians.find((g) => !g.suspended), (g) => ([g.suspended, g.suspendedIn] = [true, 1])) },
  { id: "fault-removed", what: "a false point of the authority's, recorded, removed", apply: ({ s }) => on(s.warrants.find((w) => (w.checked?.faults.length ?? 0) > 0), (w) => void w.checked!.faults.pop()) },
  // The event log.
  { id: "event-tx", what: "the transaction hash of an event", apply: ({ s }) => (s.txs.length === 0 ? false : on(eventOf(s, "warrant_vote"), (e) => (e.txHash = nudge(e.txHash)))) },
  { id: "event-vote", what: "a vote in the event log, yes to no", apply: ({ s }) => on(s.events.find((e) => e.name === "warrant_vote" && data(e).approve === true), (e) => (data(e).approve = false)) },
  { id: "event-key", what: "the key in the event log", apply: ({ s }) => on(eventOf(s, "key_set"), (e) => (data(e).key = s.groupKey!.verification[0]!)) },
  { id: "event-auditor", what: "the registry entry the key was written to, in the event log", apply: ({ s }) => on(eventOf(s, "key_set"), (e) => (data(e).auditor_id = Number(data(e).auditor_id) + 1)) },
  { id: "event-approvers", what: "who approved the warrant, in the event log", apply: ({ s }) => on(eventOf(s, "warrant_approved"), (e) => void (data(e).approvers as number[]).pop()) },
  { id: "event-late", what: "the notice date in the event of the LATE mark", apply: ({ s }) => on(eventOf(s, "warrant_late"), (e) => (data(e).notice_at = Number(data(e).notice_at) - 60)) },
  { id: "event-suspended", what: "the guardian a suspension names in the event log", apply: ({ s }) => on(eventOf(s, "guardian_suspended"), (e) => (data(e).address = s.guardians.find((g) => !g.suspended)!.address)) },
  { id: "event-item-checked", what: "the verdict on a challenged item in the event log", apply: ({ s }) => on(eventOf(s, "item_checked"), (e) => (data(e).valid = data(e).valid !== true)) },
  { id: "event-violations", what: "the count of violations in the event log", apply: ({ s }) => on(eventOf(s, "delivery_published"), (e) => (data(e).violations = Number(data(e).violations) + 3)) },
  { id: "tx-date", what: "the date of a transaction, moved before earlier ones", apply: ({ s }) => on(s.txs.filter((t) => t.closedAt !== undefined).at(-1), (t) => (t.closedAt = new Date(Date.parse(t.closedAt!) - 86_400_000).toISOString())) },
  // The opening, with the evidence package.
  { id: "amount", what: "the opened amount, in the evidence package", apply: ({ ev }) => on(ev, (e) => (e.amount = String(BigInt(e.amount) + 1n))) },
  { id: "amount-commitment", what: "the commitment to the amount that was opened", apply: ({ s, ev }) => on(ev && s.transfers.find((t) => t.event.txHash === ev.event.txHash), (t) => (t.cTransfer = s.groupKey!.key)) },

  // What the file alone cannot contradict.
  { id: "event-removed", what: "an event left out of the log", beyond: "the RPC forgets events after about 7 days, so a missing one shows nothing", apply: ({ s }) => on(eventOf(s, "authority_approval"), (e) => void s.events.splice(s.events.indexOf(e), 1)) },
  { id: "transfer-removed", what: "a transfer named by the warrant left out", beyond: "verify says that it was NOT checked and exits 3: it may be older than what the RPC keeps", apply: ({ s }) => on(approved(s), (w) => (s.transfers = s.transfers.filter((t) => t.event.txHash !== w.scope!.items[0]!.event.txHash))) },
  { id: "refused-removed", what: "a refused part left out", beyond: "the contract keeps no trace of a refusal: the list is Horizon's word", apply: ({ s }) => on(s.refused?.read?.parts.at(-1), () => void s.refused!.read!.parts.pop()) },
  { id: "unopened-amount", what: "the commitment to an amount nobody opened", beyond: "nothing else in the file depends on it", apply: ({ s, ev }) => on(s.transfers.find((t) => t.event.txHash !== ev?.event.txHash), (t) => (t.cTransfer = s.groupKey!.key)) },
  { id: "auditor-amount", what: "the encrypted amount of a transfer", beyond: "only the holders of the key can read it: nothing public in the file opens it", apply: ({ s }) => on(s.transfers[0], ({ transfer: t }) => (t.vAudS = nudge(t.vAudS))) },
  { id: "sender", what: "the sender of a transfer", beyond: "only the network has it, except where the record holds a request by account and period", apply: ({ s }) => on(s.transfers[0], (t) => (t.transfer.from = s.guardians[0]!.address)) },
  { id: "fee", what: "the fee of a transaction", beyond: "only the network has it", apply: ({ s }) => on(s.txs[0], (t) => (t.feeCharged = String(BigInt(t.feeCharged) + 1n))) },
  { id: "label", what: "the name shown for a guardian", beyond: "a name is the instance file's, not the chain's", apply: ({ s }) => on(s.guardians.find((g) => g.label), (g) => (g.label = "someone else")) },
  { id: "tx-everywhere", what: "a transaction hash, in every place the file has it", beyond: "a hash can be compared only with the network", apply: ({ s }) => {
      const e = eventOf(s, "warrant_vote");
      const was = e?.txHash;
      if (was === undefined) return false;
      for (const x of s.events) if (x.txHash === was) x.txHash = nudge(was);
      for (const t of s.txs) if (t.hash === was) t.hash = nudge(was);
      return true;
    } },
  { id: "deadline-everywhere", what: "the deadline, in the warrant and in its event alike", beyond: "the file then agrees with itself: only the network says otherwise", apply: ({ s }) => {
      const w = approved(s);
      const e = w && eventOf(s, "warrant_opened", w.id);
      if (!w || !e) return false;
      w.warrant.expiresAt += 5;
      data(e).expires_at = w.warrant.expiresAt;
      return true;
    } },
];

// ---------------------------------------------------------------- running the verifier

export interface Said {
  /** The exit code of npm run verify. */
  code: number;
  /** Its FAIL lines. */
  fails: string[];
  /** The error that stopped it before a verdict. */
  crashed?: string;
}

/** npm run verify -- --snapshot on a copy, with the package when there is one. */
async function verifyCopy(c: Copy, dir: string): Promise<Said> {
  const [file, evidence] = [join(dir, "snapshot.json"), join(dir, "evidence.json")];
  writeFileSync(file, JSON.stringify(c.s));
  if (c.ev) writeFileSync(evidence, JSON.stringify(c.ev));
  const out: string[] = [];
  try {
    const code = await runVerify(parseVerifyArgs(["--snapshot", file, ...(c.ev ? ["--evidence", evidence] : [])]), {
      ...liveDeps(),
      reader: () => {
        throw new Error("npm run tamper reads no network");
      },
      out: (l) => out.push(l),
    });
    return { code, fails: out.flatMap((l) => /^ +\S*FAIL\S* +(.*)$/.exec(l)?.[1] ?? []) };
  } catch (err) {
    return { code: 1, fails: [], crashed: errorMessage(err) };
  }
}

export interface Trial extends Said {
  record: string;
}
export interface Result {
  id: string;
  what: string;
  beyond?: string;
  /** One for each record that has such a fact. */
  trials: Trial[];
  /** A check of verify failed (exit 1) in every one of them, and none stopped it on an error. */
  caught: boolean;
}
export interface Report {
  controls: (Trial & { evidence: string | null })[];
  results: Result[];
  /** No record has such a fact. */
  absent: { id: string; what: string }[];
}

/** The evidence package the repository has of this instance, or null. */
export function evidenceOf(contract: string, root = REPO_ROOT): string | null {
  const dir = join(root, "contracts/warrant/evidence");
  const files = [join(root, "fixtures/demo/evidence.json"), ...(existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith("-evidence.json")).sort().map((f) => join(dir, f)) : [])];
  return files.find((f) => existsSync(f) && (JSON.parse(readFileSync(f, "utf8")) as { contract?: unknown }).contract === contract) ?? null;
}

/** The recorded instances of reference/, and the recorded demo: it has the violation, the suspension and the extension the others lack. */
export const defaultRecords = (root = REPO_ROOT): string[] => [
  ...readdirSync(join(root, "reference"))
    .filter((f) => f.endsWith("-snapshot.json"))
    .sort()
    .map((f) => join(root, "reference", f)),
  join(root, "fixtures/demo/snapshot.json"),
];

/** Every change on every record; `changes` for the tests. */
export async function tamper(files: string[], changes: Change[] = CHANGES): Promise<Report> {
  const dir = mkdtempSync(join(tmpdir(), "countersign-tamper-"));
  try {
    const records = files.map((f) => {
      const text = readFileSync(f, "utf8");
      const evidence = evidenceOf(parseSnapshot(text, f).contract);
      const name = relative(REPO_ROOT, f).replaceAll("\\", "/");
      return { name: name.startsWith("..") ? f : name, evidence, copy: (): Copy => ({ s: parseSnapshot(text, f), ev: evidence ? readEvidence(evidence) : null }) };
    });
    const controls: Report["controls"] = [];
    for (const r of records) controls.push({ record: r.name, evidence: r.evidence && relative(REPO_ROOT, r.evidence).replaceAll("\\", "/"), ...(await verifyCopy(r.copy(), dir)) });
    const results: Result[] = [];
    const absent: Report["absent"] = [];
    for (const { id, what, beyond, apply } of changes) {
      const trials: Trial[] = [];
      for (const r of records) {
        const c = r.copy();
        // A copy left as it was would count as a change tried.
        if (apply(c) && JSON.stringify(c) !== JSON.stringify(r.copy())) trials.push({ record: r.name, ...(await verifyCopy(c, dir)) });
      }
      if (trials.length === 0) absent.push({ id, what });
      else results.push({ id, what, ...(beyond ? { beyond } : {}), trials, caught: trials.every((t) => t.code === 1 && t.crashed === undefined) });
    }
    return { controls, results, absent };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The reports of several records as one, in the order of the records and of CHANGES. */
export function merge(reports: Report[]): Report {
  const results: Result[] = [];
  const absent: Report["absent"] = [];
  for (const { id } of CHANGES) {
    const found = reports.flatMap((r) => r.results.filter((x) => x.id === id));
    if (found.length > 0) results.push({ ...found[0]!, trials: found.flatMap((x) => x.trials), caught: found.every((x) => x.caught) });
    else absent.push(...reports.flatMap((r) => r.absent.filter((x) => x.id === id)).slice(0, 1));
  }
  return { controls: reports.flatMap((r) => r.controls), results, absent };
}

/** One process for each record: verify recomputes every proof of every copy, and the records do not depend on each other. */
async function inProcesses(files: string[]): Promise<Report> {
  const one = (file: string): Promise<Report> =>
    new Promise((done, failed) => {
      const c = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), "--json", "--snapshot", file], { stdio: ["ignore", "pipe", "inherit"] });
      let text = "";
      c.stdout.setEncoding("utf8").on("data", (b: string) => (text += b));
      c.on("error", failed);
      c.on("close", (code) => {
        if (code !== 0 && code !== 1) return failed(new Error(`${file}: the run on this record ended with ${code}`));
        try {
          done(JSON.parse(text) as Report);
        } catch (err) {
          failed(new Error(`${file}: ${errorMessage(err)}`));
        }
      });
    });
  return merge(await Promise.all(files.map(one)));
}

// ---------------------------------------------------------------- what it prints

const crashOf = (x: Result): Trial | undefined => x.trials.find((t) => t.crashed !== undefined);

/** 0: every untouched record passes, every change the file can contradict is caught, and none crashes verify. */
export const exitCode = (r: Report): number => (r.controls.every((c) => c.code === 0) && r.results.every((x) => !crashOf(x) && (x.beyond !== undefined || x.caught)) ? 0 : 1);

export interface Counts {
  kinds: number;
  caught: number;
  /** Changes the file can contradict that verify did not catch. */
  missed: number;
  /** Changes the file alone cannot contradict that verify did not catch. */
  beyond: number;
  /** Changes that stopped verify on an error in some record: neither caught nor missed. */
  crashed: number;
}
export function counts({ results }: Report): Counts {
  const left = results.filter((x) => !x.caught && !crashOf(x));
  return { kinds: results.length, caught: results.filter((x) => x.caught).length, missed: left.filter((x) => !x.beyond).length, beyond: left.filter((x) => x.beyond).length, crashed: results.filter(crashOf).length };
}

export function summaryText(r: Report): string {
  const c = counts(r);
  return `${c.kinds} kinds of change, ${c.caught} caught; ${c.missed} missed among the kinds tried that the record can contradict; ${c.beyond} that the record alone cannot contradict; ${c.crashed} crashed the verifier`;
}

const WIDTH = 110;
const cut = (t: string): string => (t.length > WIDTH ? `${t.slice(0, WIDTH - 3)}...` : t);

export function print(r: Report, out: Sink): void {
  const wide = Math.max(...r.results.map((x) => x.what.length));
  out(bold("Countersign: a published record, altered one fact at a time") + dim(" (no network, the records are only read)"));
  out("");
  out(bold("Untouched records (the control: npm run verify must pass)"));
  for (const c of r.controls) out(`  ${c.code === 0 ? green("passes") : red(`exit ${c.code}`)}  ${c.record}${c.evidence ? ` with ${c.evidence}` : ""}${(c.crashed ?? c.fails[0]) ? `: ${cut((c.crashed ?? c.fails[0])!)}` : ""}`);
  out("");
  out(bold("Altered copies: what was changed, in how many records, and the check that fails"));
  for (const x of r.results.filter((y) => !y.beyond && !crashOf(y))) {
    const passed = x.trials.filter((t) => t.code !== 1);
    const where = passed.length > 0 ? `verify exits ${passed.map((t) => `${t.code} on ${t.record}`).join(", ")}` : cut(x.trials[0]!.fails[0] ?? "");
    out(`  ${x.caught ? green("caught") : red("MISSED")}  ${x.what.padEnd(wide)}  ${x.trials.length}  ${where}`);
  }
  out("");
  out(bold("Changes the record alone cannot contradict: npm run verify without --snapshot reads the network"));
  for (const x of r.results.filter((y) => y.beyond && !crashOf(y))) {
    const codes = [...new Set(x.trials.map((t) => t.code))].sort().join(" or ");
    out(`  ${x.caught ? green("caught".padEnd(11)) : yellow(`exit ${codes}`.padEnd(11))}  ${x.what.padEnd(wide)}  ${x.trials.length}  ${x.beyond}`);
  }
  const crashes = r.results.flatMap((x) => (crashOf(x) ? [{ x, t: crashOf(x)! }] : []));
  if (crashes.length > 0) {
    out("");
    out(bold("Changes that stopped npm run verify on an error: no check found them"));
    for (const { x, t } of crashes) out(`  ${red("CRASHED")}  ${x.what.padEnd(wide)}  ${x.trials.length}  ${t.record}: ${cut(t.crashed!)}`);
  }
  if (r.absent.length > 0) {
    out("");
    out(dim(`Not tried, nothing to alter in ${r.controls.length === 1 ? "this record" : "these records"}: ${r.absent.map((a) => a.what).join("; ")}`));
  }
  out("");
  out(summaryText(r));
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const l = readLine(argv, "tamper", { flags: ["--json"], values: ["--snapshot"] });
  if (l.kind === "help") {
    process.stdout.write(`${readFileSync(new URL(import.meta.url), "utf8").split("*/\n")[0]!.replace(/^\/\*\*?\n?|^ \* ?/gm, "").trimEnd()}\n`);
    return;
  }
  if (l.kind === "bad") {
    process.stderr.write(`error: ${l.message}\n`);
    process.exitCode = 2;
    return;
  }
  const at = argv.findIndex((a) => a.split("=")[0] === "--snapshot");
  const file = at < 0 ? undefined : argv[at]!.includes("=") ? argv[at]!.slice("--snapshot=".length) : argv[at + 1]!;
  let r: Report;
  try {
    r = file !== undefined ? await tamper([file]) : await inProcesses(defaultRecords());
  } catch (err) {
    process.stderr.write(`error: ${errorMessage(err)}\n`);
    process.exitCode = 2;
    return;
  }
  if (argv.includes("--json")) process.stdout.write(`${JSON.stringify({ ...counts(r), ...r }, null, 2)}\n`);
  else print(r, (x) => process.stdout.write(`${x}\n`));
  process.exitCode = exitCode(r);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

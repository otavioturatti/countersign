/**
 * npm run verify: an independent verifier that only reads the network.
 *
 *   npm run verify                          the demo instance (.warrant-demo/instance.json) if there is one,
 *                                           else reference/testnet.json: setup and every warrant
 *   npm run verify -- --setup               DKG proofs, K = sum of A_j0, K_i, registry key == K, and who can still
 *                                           replace that key without the quorum (src/registry-access.ts)
 *   npm run verify -- --warrant <id>        votes, deliveries, scope, publication, violations
 *   npm run verify -- --evidence <file>     an authority's evidence package against the chain
 *   npm run verify -- --reference           the reference instance with the three real guardians
 *   npm run verify -- --watch [seconds]     keep reading and print what changes (Ctrl+C stops)
 *   npm run verify -- --snapshot <file>     verify a recorded snapshot, no network (fixtures/demo), and that its state
 *                                           agrees with its events on the facts src/record-checks.ts compares
 *   npm run verify -- --attacks [file]      the attacks of npm run attacks: each recorded transaction FAILED on testnet
 *                                           (default: contracts/warrant/evidence/testnet-attacks.json)
 *   npm run verify -- --attacks --history, --joint --history   every transaction of that record against the history
 *                                           archives too; without --history, only those the RPC no longer keeps
 *   npm run verify -- --archive <file>      transfers older than the RPC's 7 days from npm run archive's file
 *                                           (default: reference/archive/<token>.json, when the repository has it)
 *   npm run verify -- --reference --history the recorded transactions against the SDF's history archives, which keep
 *                                           them after the RPC's 7 days (src/history.ts says what that establishes);
 *                                           done without asking when a transfer had to come from the event archive
 *   npm run verify -- --request             the recorded request by account and period (reference/request.json): its
 *                                           warrants together name exactly the account's transfers in the period
 *   npm run verify -- --statement <file>    the statement of a request that someone holds is the one the chain
 *                                           commits to (src/request-checks.ts)
 *   npm run verify -- --joint [--offline]   the recorded runs of npm run demo:joint (reference/joint-testnet.json):
 *                                           no key of their joint accounts acts alone, read from the ledger,
 *                                           and their calls carry two signatures; --offline: from the file alone
 *
 * Instance: one of --instance <file>, --contract C... [--token C...], --reference, --request or --snapshot. Exit code 0
 * when every fact was checked and the records are consistent (misbehaviour that
 * the contract recorded is a warning, not a failure), 1 when something does not
 * check, 2 on bad usage or an unreadable instance file, 3 when nothing failed
 * but some fact could not be checked (a SKIP line says which and what to run):
 * the run is incomplete, never a success. With --evidence: 0 only for
 * ACCEPTED, 1 for REJECTED, 3 for PENDING (a fact not checkable yet, such as
 * a scope still sealed).
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { errorMessage, explorerContract, explorerTx, loadInstance, rawRpc, tokenPins, warrantPins, type Instance, type RawRpc, type TokenPins } from "@warrant/chain";

import { ArchiveTransferLookup, archiveFor, loadArchive } from "../../guardian/src/archive.js";
import { ATTACKS_RECORD, attackHistory, chainChecks, loadAttackRecord, recordChecks } from "./attacks/record.js";
import { doubtOf, refusedNote } from "./checked-checks.js";
import { evidenceChecks, setupChecks, warrantChecks, type CheckLine, type Evidence, type Pinned } from "./checks.js";
import { collect, type CollectOptions, type InstanceInfo, type InstanceReader } from "./collect.js";
import { readEvidence } from "./evidence.js";
import { liveCodeLines, pinnedBuilds } from "./facts.js";
import { checkHistory, historyLines, recordedTransactions, type HistoryFetch, type RecordedTx } from "./history.js";
import { REPO_ROOT, contractWasmHash, demoDir } from "./infra.js";
import { loadInstanceLog } from "./instance-log.js";
import { jointLiveChecks, jointRecordChecks, jointRecordPath, jointTransactions, liveJointReader, readJointRecord, separateWasm, type JointReader } from "./joint-record.js";
import { LiveReader, infoOf } from "./live.js";
import { recordContradictions } from "./record-checks.js";
import { registryLines, type AccessReader } from "./registry-access.js";
import { partIds, requestChecks, requestTitle, requestsOf, statementChecks } from "./request-checks.js";
import { readAccountHistory } from "./request-history.js";
import { parseSnapshot, type Snapshot } from "./snapshot.js";
import { bold, checkLine, dim, green, red, tally, yellow, type Sink } from "./ui.js";

export interface VerifyArgs {
  setup: boolean;
  warrants: number[];
  evidence?: string;
  reference: boolean;
  /** The recorded request by account and period (reference/request.json). */
  request?: boolean;
  /** A request statement to hold against the chain. */
  statement?: string;
  /** Seconds between reads. */
  watch?: number;
  /** Stop watching after this many reads (tests). */
  rounds?: number;
  contract?: string;
  token?: string;
  instance?: string;
  snapshot?: string;
  /** The token's event archive (npm run archive), for transfers the RPC no longer has. */
  archive?: string;
  /** Check the recorded transactions against the network's history archives. */
  history?: boolean;
  /** The recorded run of npm run demo:joint instead of an instance. */
  joint?: boolean;
  /** --joint without the network. */
  offline?: boolean;
  /** The record of npm run attacks to check against the testnet, instead of an instance. */
  attacks?: string;
}

export interface VerifyDeps {
  out: Sink;
  root: string;
  env: Record<string, string | undefined>;
  /** A reader for an instance (live: the testnet RPC). */
  reader: (info: InstanceInfo) => { reader: InstanceReader; info: InstanceInfo };
  sleep: (ms: number) => Promise<void>;
  /** The token of the event archive given with --archive: it is used only for that token's transfers. */
  archiveToken?: string;
  /** Fetches from the history archives (the global fetch by default; a fake one in tests). */
  historyFetch?: HistoryFetch;
  /** What --joint reads from the network. */
  joint?: JointReader;
  /** Raw JSON-RPC calls, for --attacks (default: the testnet RPC). */
  raw?: RawRpc;
  /** The wasm hash a contract runs, for --attacks and --joint (default: read from the testnet). */
  code?: (contract: string) => Promise<string | null>;
  /** Who holds the roles of a contract's registry (default: read from the testnet). */
  registry?: AccessReader;
}

export function parseVerifyArgs(argv: string[]): VerifyArgs {
  const a: VerifyArgs = { setup: false, warrants: [], reference: false };
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i]!;
    const value = (name: string) => {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`${name} needs a value`);
      return v;
    };
    switch (k) {
      case "--setup":
        a.setup = true;
        break;
      case "--warrant": {
        const id = Number(value("--warrant"));
        if (!Number.isInteger(id) || id < 1) throw new Error("--warrant needs a warrant id (1, 2, ...)");
        a.warrants.push(id);
        break;
      }
      case "--evidence":
        a.evidence = value("--evidence");
        break;
      case "--reference":
        a.reference = true;
        break;
      case "--request":
        a.request = true;
        break;
      case "--statement":
        a.statement = value("--statement");
        break;
      case "--watch": {
        const next = argv[i + 1];
        a.watch = next !== undefined && /^\d+$/.test(next) ? Number(argv[++i]) : 30;
        break;
      }
      case "--contract":
        a.contract = value("--contract");
        break;
      case "--token":
        a.token = value("--token");
        break;
      case "--instance":
        a.instance = value("--instance");
        break;
      case "--snapshot":
        a.snapshot = value("--snapshot");
        break;
      case "--archive":
        a.archive = value("--archive");
        break;
      case "--history":
        a.history = true;
        break;
      case "--joint":
        a.joint = true;
        break;
      case "--offline":
        a.offline = true;
        break;
      case "--attacks": {
        const next = argv[i + 1];
        a.attacks = next !== undefined && !next.startsWith("--") ? argv[++i]! : ATTACKS_RECORD;
        break;
      }
      default:
        throw new Error(`unknown option ${k} (npm run verify -- --help)`);
    }
  }
  if (a.offline && !a.joint) throw new Error("--offline goes with --joint; for a recorded instance use --snapshot <file>");
  if (a.joint && argv.some((k) => !["--joint", "--offline", "--history"].includes(k))) throw new Error("--joint checks its own recorded run: give it alone, or with --offline or --history");
  if (a.offline && a.history) throw new Error("--history reads the network's history archives: --offline reads no network");
  // Combinations that would check less than they seem to are refused (verification of Dec 20, N5).
  const sources = (["contract", "instance", "reference", "request", "snapshot"] as const).filter((n) => (n === "reference" ? a.reference : a[n] !== undefined));
  if (a.attacks !== undefined && argv.some((x) => x.startsWith("--") && x !== "--attacks" && x !== "--history")) throw new Error("--attacks checks the record of npm run attacks and nothing else: run it alone, or with --history");
  if (sources.length > 1) throw new Error(`give one instance: ${sources.map((n) => `--${n}`).join(" and ")} name different things`);
  if (a.token !== undefined && a.contract === undefined) throw new Error("--token goes with --contract: an instance file or a snapshot names its own token");
  if (a.watch !== undefined && a.evidence !== undefined) throw new Error("--watch gives no verdict: check --evidence without --watch");
  if (a.watch !== undefined && a.snapshot !== undefined) throw new Error("--watch reads the network again and again: a --snapshot does not change");
  if (a.history && a.snapshot !== undefined) throw new Error("--history reads the network's history archives: a --snapshot is checked with no network");
  if (a.history && a.watch !== undefined) throw new Error("--watch gives no verdict: check --history without --watch");
  return a;
}

const sectionHead = (out: Sink, text: string) => {
  out("");
  out(bold(text));
};

function printLines(out: Sink, lines: CheckLine[]): void {
  for (const l of lines) out(checkLine(l));
}

/** Exit code of a run whose lines failed nowhere but left some fact unchecked. */
export const INCOMPLETE = 3;

export function summary(out: Sink, lines: CheckLine[]): number {
  const t = tally(lines);
  out("");
  out(
    `${t.ok + t.warn + t.fail} facts checked: ${green(`${t.ok} ok`)}, ${t.warn ? yellow(`${t.warn} warnings`) : "0 warnings"} (misbehaviour or lateness the contract recorded${refusedNote(lines)}, a superseded build, or someone who can replace the registry's key), ${t.fail ? red(`${t.fail} failed`) : "0 failed"}${
      t.unchecked ? `; ${bold(yellow(`${t.unchecked} NOT checked`))} (the SKIP lines: the run is incomplete, not a success)` : ""
    }`,
  );
  return t.fail > 0 ? 1 : t.unchecked > 0 ? INCOMPLETE : 0;
}

/** The instance to read: --instance, --contract, --reference, the demo's, or the reference file. */
/**
 * `missing` with `notYet`: the instance file says contract null (the reference instance before its guardians
 * run it), the one case --reference exits 0 for. Without it: no file, or a file that is unreadable, of another
 * network or malformed, an error.
 */
export async function resolveInstance(a: Pick<VerifyArgs, "contract" | "token" | "instance" | "reference" | "request">, d: VerifyDeps): Promise<{ info: InstanceInfo; source: string } | { missing: string; notYet?: true }> {
  if (a.contract) {
    return { info: { contract: a.contract, registry: "", auditorId: -1, token: a.token ?? "" }, source: "--contract" };
  }
  const demo = join(d.env.WARRANT_DEMO_DIR ? demoDir(d.env) : join(d.root, ".warrant-demo"), "instance.json");
  const reference = join(d.root, "reference", "testnet.json");
  const path = a.instance ?? (a.request ? join(d.root, "reference", "request.json") : a.reference ? reference : existsSync(demo) ? demo : reference);
  if (!existsSync(path)) return { missing: `no instance file at ${path}` };
  let inst: Instance;
  try {
    inst = loadInstance(path);
  } catch (err) {
    return { missing: errorMessage(err) };
  }
  if (!inst.deployed) {
    const what = path === reference ? "The reference instance with the three real guardians" : `The instance in ${path}`;
    return { missing: `${what} does not exist yet (contract is null${inst.note ? `: ${inst.note}` : ""}). Run npm run demo to see a full instance on the testnet, or npm run verify -- --snapshot fixtures/demo/snapshot.json offline.`, notYet: true };
  }
  return { info: infoOf(inst), source: path === reference ? "reference/testnet.json" : path === demo ? "the demo (.warrant-demo/instance.json)" : path };
}

/** The instance read live. The registry and the auditor id are always the contract's config(); what the instance file names is compared with them. */
export async function liveSnapshot(info: InstanceInfo, d: VerifyDeps, opts: CollectOptions = {}): Promise<Snapshot> {
  const { reader, info: full } = d.reader(info);
  return collect(reader, full, opts);
}

/** The recorded transactions against the network's history archives: with --history, or when a transfer had to come from the repository's event archive. */
async function historySection(info: InstanceInfo, reader: InstanceReader, s: Snapshot, asked: boolean, d: VerifyDeps): Promise<CheckLine[]> {
  const archive = reader.eventArchive?.() ?? null;
  if (!asked && !archive?.used) return [];
  sectionHead(d.out, "Recorded transactions, in the network's history archives");
  if (!asked) d.out(dim("  the RPC no longer has a transfer checked above (it came from the repository's event archive), so the records are checked against the network's own"));
  return archiveLines(recordedTransactions(info, archive?.file ?? null, loadInstanceLog(d.root, info.contract), s.refused?.read?.parts), d);
}

async function archiveLines(txs: readonly RecordedTx[], d: VerifyDeps): Promise<CheckLine[]> {
  const lines = historyLines(await checkHistory(txs, d.historyFetch ? { fetch: d.historyFetch } : {}));
  printLines(d.out, lines);
  return lines;
}

/** A recorded run's transactions against the history archives: all of them with --history, else those the RPC no longer keeps. */
async function recordHistory(all: readonly RecordedTx[], gone: readonly string[], asked: boolean, d: VerifyDeps): Promise<CheckLine[]> {
  const txs = asked ? all : all.filter((t) => gone.includes(t.hash));
  if (txs.length === 0) return [];
  sectionHead(d.out, "Recorded transactions, in the network's history archives");
  if (gone.length > 0) d.out(dim(`  the RPC no longer has ${gone.length} of the transactions above, so their ledger and outcome are checked against the network's history archives`));
  return archiveLines(txs, d);
}

/**
 * The requests by account and period whose statement is published: against what the RPC shows, and against the history
 * archives when the RPC no longer has the whole period, or with --history. Without --history at most
 * UNASKED_CHECKPOINTS are downloaded.
 */
const UNASKED_CHECKPOINTS = 24;
async function requestSection(s: Snapshot, a: VerifyArgs, live: boolean, d: VerifyDeps): Promise<CheckLine[]> {
  const all: CheckLine[] = [];
  const print = (lines: CheckLine[]) => {
    printLines(d.out, lines);
    all.push(...lines);
  };
  if (a.statement !== undefined) {
    sectionHead(d.out, "Request statement");
    print(statementChecks(s, readFileSync(a.statement, "utf8"), a.statement));
  }
  const everything = !a.setup && a.warrants.length === 0 && !a.evidence;
  const { groups, damaged } = requestsOf(s.warrants);
  const bad = damaged.filter((x) => everything || a.warrants.includes(x.id));
  if (bad.length) {
    sectionHead(d.out, "Request by account and period");
    print(bad.map((x) => ({ verdict: "fail", text: `the published order text of warrant ${x.id} carries a request that cannot be read: ${x.why}` })));
  }
  for (const g of groups.filter((x) => everything || a.warrants.some((id) => partIds(x).includes(id) || x.carriers.includes(id)))) {
    sectionHead(d.out, requestTitle(g));
    const r = g.statement;
    const seen = s.requests?.find((x) => x.statement === g.text);
    const rpc = seen?.read ?? null;
    const whole = rpc !== null && rpc.startKnown && rpc.endKnown;
    let unread = seen?.why;
    if (live && (a.history || !whole) && r.contract === s.contract && r.token === s.token) {
      try {
        const h = await readAccountHistory({ token: r.token, account: r.account, from: r.from, to: r.to, firstLedger: r.firstLedger, lastLedger: r.lastLedger }, { ...(d.historyFetch ? { fetch: d.historyFetch } : {}), ...(a.history ? {} : { maxCheckpoints: UNASKED_CHECKPOINTS }) });
        const lines = requestChecks(s, g, h.read, { where: `read from the network's history archives, ${h.archives.join(" and ")} agree` });
        // The RPC covers the period too: the archives' answer is a second one, and only its verdict is new.
        if (whole) print(requestChecks(s, g, rpc));
        print(whole ? lines.filter((l) => /^(COMPLETE|CANNOT TELL|MISSING|EXTRA|REPEATED)/.test(l.text)) : lines);
        d.out(dim(`  ${(h.bytes / 1e6).toFixed(1)} MB read from the history archives`));
        continue;
      } catch (err) {
        unread = `${unread ? `${unread}; ` : ""}the history archives: ${errorMessage(err)}${a.history ? "" : "; --history reads up to a day of them"}`;
        if (whole) print([{ verdict: "unchecked", text: `the request against ${unread}` }]);
      }
    }
    print(requestChecks(s, g, rpc, { ...(unread ? { unread } : {}), ...(live ? {} : { where: "as this snapshot recorded it" }) }));
  }
  return all;
}

/**
 * The setup and the warrants asked for. An evidence package stands on the
 * instance it names: with --evidence the setup (the code the instance runs,
 * K, every K_i, the registry key) and the evidence's warrant are always
 * checked too, and the verdict counts them.
 */
function verifySnapshot(s: Snapshot, a: VerifyArgs, out: Sink, pinned: readonly Pinned[], token: TokenPins, registry: CheckLine[], evidenceWarrant?: number): CheckLine[] {
  const all: CheckLine[] = [];
  const everything = !a.setup && a.warrants.length === 0 && !a.evidence;
  if (a.setup || everything || a.evidence !== undefined) {
    sectionHead(out, "Setup: guardians, key creation, registry");
    const l = [...setupChecks(s, pinned, token), ...registry];
    printLines(out, l);
    all.push(...l);
  }
  const asked = a.warrants.length ? a.warrants : everything ? s.warrants.map((w) => w.id) : [];
  const ids = evidenceWarrant !== undefined && !asked.includes(evidenceWarrant) && s.warrants.some((w) => w.id === evidenceWarrant) ? [...asked, evidenceWarrant] : asked;
  for (const id of ids) {
    sectionHead(out, `Warrant ${id}`);
    const l = warrantChecks(s, id, token);
    printLines(out, l);
    all.push(...l);
  }
  if (everything && s.warrants.length === 0) out(dim("\nno warrant yet"));
  for (const g of s.gaps) out(dim(`  not available: ${g}`));
  return all;
}

const buildsOf = (root: string): ReadonlySet<string> => new Set(warrantPins(root).map((p) => p.sha256));

/** The contract reference/testnet.json names under `root`, or null (no file, not deployed yet, unreadable). */
function referenceContract(root: string): string | null {
  try {
    const f = JSON.parse(readFileSync(join(root, "reference", "testnet.json"), "utf8")) as { contract?: unknown };
    return typeof f.contract === "string" ? f.contract : null;
  } catch {
    return null;
  }
}

/**
 * The evidence package against the chain. `instance`: the lines of the setup
 * and of the evidence's warrant, printed above. ACCEPTED only when none of
 * them failed and none was left unchecked: an opening is worth what the
 * instance it stands on is worth (its code, its key, its registry).
 */
/** `recorded`: the snapshot file the verdict was reached against, when it was not the chain (--snapshot). */
function evidenceSection(s: Snapshot, e: Evidence, path: string, out: Sink, instance: CheckLine[], reference: string | null, token: TokenPins, recorded?: string): { lines: CheckLine[]; code: number } {
  sectionHead(out, `Evidence ${path}`);
  out(`  instance ${s.contract}${reference === s.contract ? " (the reference instance of reference/testnet.json)" : ""}`);
  if (reference !== null && reference !== s.contract) out(yellow(`  this is not the reference instance named in reference/testnet.json (${reference}): make sure it is the instance the court relied on`));
  if (e.contract !== s.contract) {
    out(red(`  the evidence is for contract ${e.contract}, not ${s.contract}`));
    return { lines: [], code: 1 };
  }
  const r = evidenceChecks(s, e, token);
  printLines(out, r.lines);
  const failed = instance.filter((l) => l.verdict === "fail").length;
  const skipped = instance.filter((l) => l.verdict === "unchecked").length;
  const skippedHere = r.lines.filter((l) => l.verdict === "unchecked").length;
  const verdict = r.verdict === "REJECTED" || failed > 0 ? "REJECTED" : r.verdict === "PENDING" || skipped > 0 ? "PENDING" : "ACCEPTED";
  const why: string[] = [];
  if (failed > 0 && r.verdict !== "REJECTED") why.push(`the instance it stands on fails ${failed} check(s) above (its code, key, registry or warrant)`);
  if (verdict === "PENDING" && skipped > 0) why.push(`${skipped} fact(s) about the instance could not be checked (the SKIP lines above)`);
  if (verdict === "PENDING" && skippedHere > 0) why.push(`${skippedHere} fact(s) of the evidence could not be checked (the SKIP lines above)`);
  if (verdict === "PENDING" && r.sealed) why.push("consistent so far; the scope is still sealed, run again after the notice date");
  // A superseded build is a warning, not a failure: the verdict names it too (verification of Dec 20, N10).
  const superseded = instance.map((l) => (l.verdict === "warn" ? /^the instance runs wasm .*, the pinned build (\S+), superseded \(by (\S+)\):/.exec(l.text) : null)).find((m) => m);
  if (superseded) why.push(`the instance runs a superseded build, ${superseded[1]}, replaced by ${superseded[2]}: the WARN above`);
  // Offline, every fact is the file's word: the verdict says so, not only the header (verification of Dec 20, N9).
  if (recorded !== undefined) why.push(`against the recorded snapshot ${recorded}, not the chain: worth what that file is worth`);
  const colour = verdict === "ACCEPTED" ? green : verdict === "PENDING" ? yellow : red;
  out(`  verdict: ${colour(verdict)}${why.length ? ` (${why.join("; ")})` : ""}`);
  // PENDING is not a success: a script that runs verify --evidence must not take it for ACCEPTED (verification of Dec 20, N14).
  return { lines: r.lines, code: verdict === "REJECTED" ? 1 : verdict === "PENDING" ? INCOMPLETE : 0 };
}

/** The exit code of several results: a failure (1) first, then an incomplete run (3), then bad usage (2). */
const worst = (...codes: number[]): number => (codes.includes(1) ? 1 : codes.includes(INCOMPLETE) ? INCOMPLETE : codes.includes(2) ? 2 : 0);

// ---------------------------------------------------------------- watch

function changes(prev: Snapshot | null, s: Snapshot): string[] {
  const out: string[] = [];
  if (!prev) {
    out.push(`${s.guardians.length} guardians, key epoch ${s.epoch}${s.groupKey ? ", group key set" : ", no group key yet"}, ${s.warrants.length} warrant(s)`);
    for (const w of s.warrants) out.push(`warrant ${w.id}: ${w.status.state}`);
    return out;
  }
  if (!prev.groupKey && s.groupKey) out.push(`group key set (epoch ${s.groupKey.epoch})`);
  if (prev.groupKey && s.groupKey && prev.groupKey.key !== s.groupKey.key) out.push(`group key changed (epoch ${s.groupKey.epoch})`);
  if (prev.registryKey !== s.registryKey) out.push(`registry key of auditor id ${s.auditorId} changed${s.registryKey === s.groupKey?.key ? " (now the group key)" : ""}`);
  for (const w of s.warrants) {
    const p = prev.warrants.find((x) => x.id === w.id);
    if (!p) {
      out.push(`warrant ${w.id} opened: ${w.status.state}`);
      continue;
    }
    if (p.status.state !== w.status.state) out.push(`warrant ${w.id}: ${p.status.state} -> ${w.status.state}`);
    for (const g of w.warrant.approvals) if (!p.warrant.approvals.includes(g)) out.push(`warrant ${w.id}: guardian ${g} voted yes`);
    for (const g of w.warrant.rejections) if (!p.warrant.rejections.includes(g)) out.push(`warrant ${w.id}: guardian ${g} voted no`);
    for (const d of w.deliveries) if (!p.deliveries.some((x) => x.guardian === d.guardian)) out.push(`warrant ${w.id}: guardian ${d.guardian} delivered`);
    if (!p.scope && w.scope) out.push(`warrant ${w.id}: scope revealed (${w.scope.items.length} event(s))`);
    for (const x of w.published) if (!p.published.some((y) => y.guardian === x.guardian)) out.push(`warrant ${w.id}: guardian ${x.guardian}'s delivery published`);
    for (const v of w.violations.slice(p.violations.length)) out.push(`warrant ${w.id}: violation: ${v.kind} by guardian ${v.guardian} (item ${v.slot})`);
    if (w.extensions.length > p.extensions.length) out.push(`warrant ${w.id}: notice date extended`);
  }
  const before = new Set(prev.refused?.read?.parts.map((p) => p.tx));
  for (const p of prev.refused?.read ? (s.refused?.read?.parts ?? []) : []) if (!before.has(p.tx) && doubtOf(s, p) === null) out.push(`warrant ${p.warrant ?? "?"}: the contract refused a part guardian ${s.guardians.find((g) => g.address === p.account)?.index ?? p.account} sent for slot ${p.slot ?? "?"}: ${explorerTx(p.tx)}`);
  for (const g of s.guardians) if (g.suspended && !prev.guardians.find((x) => x.index === g.index)?.suspended) out.push(`guardian ${g.index} suspended (warrant ${g.suspendedIn})`);
  return out;
}

/** Prints what changes, and every new failure or fact it could not check (the code against the pinned builds included). Exit 1 on a failure, 3 when only some fact was left unchecked. */
async function watch(info: InstanceInfo, a: VerifyArgs, d: VerifyDeps): Promise<number> {
  d.out(`watching ${info.contract} every ${a.watch} s (Ctrl+C stops)`);
  const pinned = pinnedBuilds(d.root);
  const token = tokenPins(d.root);
  const linesOf = (s: Snapshot) => [...setupChecks(s, pinned, token), ...s.warrants.flatMap((w) => warrantChecks(s, w.id, token))];
  let prev: Snapshot | null = null;
  let worst = 0;
  for (let round = 1; a.rounds === undefined || round <= a.rounds; round += 1) {
    const s = await liveSnapshot(info, d);
    const at = new Date(s.ledgerTime * 1000).toISOString().slice(11, 19);
    for (const c of changes(prev, s)) d.out(`${dim(`${at} ledger ${s.ledger}`)}  ${c}`);
    const bad = linesOf(s).filter((l) => l.verdict === "fail" || l.verdict === "unchecked");
    const known = new Set(prev ? linesOf(prev).filter((l) => l.verdict === "fail" || l.verdict === "unchecked").map((l) => l.text) : []);
    for (const l of bad) if (!known.has(l.text)) d.out(checkLine(l));
    if (bad.some((l) => l.verdict === "fail")) worst = 1;
    else if (bad.length && worst === 0) worst = INCOMPLETE;
    prev = s;
    if (a.rounds !== undefined && round === a.rounds) break;
    await d.sleep((a.watch ?? 30) * 1000);
  }
  return worst;
}

// ---------------------------------------------------------------- attacks

/** The record of npm run attacks against itself, then each of its transactions against the testnet. */
async function verifyAttacks(path: string, history: boolean, d: VerifyDeps): Promise<number> {
  const out = d.out;
  out(bold("Countersign verifier: recorded attacks") + dim(" (read-only: testnet RPC, signs nothing)"));
  const r = loadAttackRecord(path);
  out(`run ${r.run}, contract ${r.contract}`);
  sectionHead(out, "The record against itself");
  const own = recordChecks(r);
  printLines(out, own);
  sectionHead(out, "Each transaction on the testnet");
  const { lines: chain, gone } = await chainChecks(r, d.raw ?? rawRpc);
  chain.push(...(await liveCodeLines(r.contract, r.wasmSha256, d.code ?? contractWasmHash)));
  chain.push(...(await registryLines({ contract: r.contract }, buildsOf(REPO_ROOT), d.registry)));
  printLines(out, chain);
  const archives = await recordHistory(attackHistory(r), gone, history, d);
  const uncoded = r.attacks.filter((a) => gone.includes(a.hash)).length;
  if (uncoded > 0) printLines(out, [{ verdict: "info", text: `the error code of ${uncoded} ${uncoded === 1 ? "attack" : "attacks"} now rests on the committed record alone: the RPC no longer has the diagnostic events, and the archives hold only that the call trapped` }]);
  return summary(out, [...own, ...chain, ...archives]);
}

// ---------------------------------------------------------------- main

/** The recorded run with the two joint accounts: from the file, then (unless --offline) against the ledger. */
async function verifyJoint(a: VerifyArgs, d: VerifyDeps): Promise<number> {
  const out = d.out;
  out(bold("Countersign verifier") + dim(a.offline ? " (recorded run, no network)" : " (read-only: testnet RPC, signs nothing)"));
  const path = jointRecordPath(d.root);
  if (!existsSync(path)) {
    out(red(`no recorded run at ${path}`));
    return 2;
  }
  const r = readJointRecord(path);
  out(`joint authority and organisation seat, recorded ${r.recordedAt} (reference/joint-testnet.json), instance ${r.contract}`);
  if (r.separate) out(`the authority's commands in separate processes, recorded ${r.separate.recordedAt}, instance ${r.separate.contract}`);
  sectionHead(out, "From the record alone");
  const lines = jointRecordChecks(r);
  printLines(out, lines);
  if (!a.offline) {
    sectionHead(out, "From the ledger");
    const { lines: live, gone } = await jointLiveChecks(r, d.joint ?? liveJointReader);
    live.push(...(await liveCodeLines(r.contract, r.wasmSha256, d.code ?? contractWasmHash)));
    if (r.separate) live.push(...(await liveCodeLines(r.separate.contract, separateWasm(r), d.code ?? contractWasmHash)));
    for (const x of [{ contract: r.contract }, ...(r.separate ? [{ contract: r.separate.contract, label: "separate processes" }] : [])]) live.push(...(await registryLines(x, buildsOf(d.root), d.registry)));
    printLines(out, live);
    lines.push(...live, ...(await recordHistory(jointTransactions(r), gone, a.history ?? false, d)));
  }
  return summary(out, lines);
}

export async function runVerify(a: VerifyArgs, d: VerifyDeps): Promise<number> {
  if (a.joint) return verifyJoint(a, d);
  const out = d.out;
  if (a.attacks !== undefined) return verifyAttacks(a.attacks, a.history ?? false, d);
  out(bold("Countersign verifier") + dim(a.snapshot ? " (recorded snapshot, no network)" : " (read-only: testnet RPC, signs nothing)"));
  let ev: Evidence | undefined;
  if (a.evidence) {
    try {
      ev = readEvidence(a.evidence);
    } catch (err) {
      out(red(`evidence ${a.evidence}: ${errorMessage(err)}`));
      return 1;
    }
  }
  let s: Snapshot;
  let live: { reader: InstanceReader; info: InstanceInfo } | undefined;
  if (a.snapshot) {
    s = parseSnapshot(readFileSync(a.snapshot, "utf8"), a.snapshot);
    out(`instance ${s.contract} as recorded at ledger ${s.ledger} (${s.takenAt})`);
  } else {
    const r = await resolveInstance(a, d);
    if ("missing" in r) {
      out(r.missing);
      // The reference instance not deployed yet is a fact, exit 0; an evidence package with no instance to stand on was not checked.
      if (ev) out(red(`the evidence package was NOT checked: it names contract ${ev.contract}; run npm run verify -- --evidence ${a.evidence} --contract ${ev.contract}`));
      return a.reference && r.notYet && !ev ? 0 : 2;
    }
    if (d.archiveToken !== undefined && r.info.token && d.archiveToken !== r.info.token) {
      out(yellow(`--archive holds the events of token ${d.archiveToken}, not of this instance's token ${r.info.token}: it is not used`));
    }
    if (a.watch !== undefined) return watch(r.info, a, d);
    // The evidence's transfer is read even while the scope is sealed (before the notice date nothing else names it).
    live = d.reader(r.info);
    s = await collect(live.reader, live.info, ev ? { transfers: [{ event: ev.event }] } : {});
    out(`instance ${s.contract} (${r.source}), ledger ${s.ledger} at ${s.takenAt}`);
    out(dim(`  ${explorerContract(s.contract)}`));
  }
  // The builds this repository pins: none outside a checkout of it, and then the code the instance runs is not checked (a SKIP line).
  const token = tokenPins(d.root);
  const setup = a.setup || a.evidence !== undefined || a.warrants.length === 0;
  const registry: CheckLine[] = !setup ? [] : live ? await registryLines({ contract: s.contract }, buildsOf(d.root), d.registry) : [{ verdict: "info", text: "who can still replace the registry's key is not in a snapshot: npm run verify reads it from the network" }];
  const lines = verifySnapshot(s, a, out, pinnedBuilds(d.root), token, registry, ev?.warrant);
  lines.push(...(await requestSection(s, a, live !== undefined, d)));
  // A recorded file can be altered: its state is compared with its events, fact by fact (live, both copies come from the network).
  const own = live ? [] : recordContradictions(s);
  if (own.length > 0) {
    sectionHead(out, "The record against itself");
    printLines(out, own);
    lines.push(...own);
  }
  if (live) lines.push(...(await historySection(live.info, live.reader, s, a.history ?? false, d)));
  let code = 0;
  if (ev && a.evidence) {
    const e = evidenceSection(s, ev, a.evidence, out, [...lines], referenceContract(d.root), token, a.snapshot);
    lines.push(...e.lines);
    code = e.code;
  }
  return worst(code, summary(out, lines));
}

/**
 * The network, read only. Without --archive, the transfers the RPC no longer has come from the archive committed for
 * the instance's token (reference/archive/<token>.json), as in the guardian's review: the reference instance stays
 * checkable after the RPC's 7 days.
 */
export function liveDeps(archivePath?: string, root = REPO_ROOT, env: VerifyDeps["env"] = process.env): VerifyDeps {
  const archive = archivePath ? new ArchiveTransferLookup(loadArchive(archivePath)) : null;
  return {
    out: (l) => process.stdout.write(`${l}\n`),
    root,
    env,
    reader: (info) => {
      const r = new LiveReader(info, archive ?? archiveFor(info.token, env, root));
      return { reader: r, info: r.info };
    },
    sleep: (ms) => new Promise((res) => setTimeout(res, ms)),
    ...(archive ? { archiveToken: archive.file.token } : {}),
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]!.replace(/^\/\*\*?|^ \* ?/gm, "")}\n`);
    return;
  }
  let a: VerifyArgs;
  try {
    a = parseVerifyArgs(argv);
  } catch (err) {
    process.stderr.write(`${errorMessage(err)}\n`);
    process.exitCode = 2;
    return;
  }
  process.exitCode = await runVerify(a, liveDeps(a.archive));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    process.stderr.write(`error: ${errorMessage(err)}\n`);
    process.exitCode = 1;
  });
}

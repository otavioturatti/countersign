/**
 * The public record of a three-machines run (reference/machines-testnet.json)
 * and its check. The record is an instance file (npm run verify -- --instance
 * reads it) with a `machines` part: the run, the operating system each address
 * was announced from, and every transaction the instance recorded.
 */

import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { FeeBumpTransaction, Keypair, StrKey, TransactionBuilder } from "@stellar/stellar-sdk";
import { TESTNET, errorMessage, explorerAccount, explorerContract, explorerTx, parseInstance, type InstanceFile, type InstanceGuardian } from "@warrant/chain";

import { MAX_ITEMS } from "@warrant/core";

import type { CheckLine } from "../checks.js";
import type { HistoryReport, RecordedTx } from "../history.js";
import { REPO_ROOT } from "../infra.js";
import { describeEnvelope } from "../live.js";
import { xlm } from "../ui.js";
import { GUARDIANS, plain } from "./board.js";

export interface MachineTx {
  hash: string;
  ledger: number;
  /** "guardian 1", "coordinator" or "authority". */
  who: string;
  source: string;
  fn: string;
  /** The signed transaction, base64 XDR: with it the record can be checked with no network. */
  envelope?: string;
}

export interface MachinesRecord extends InstanceFile {
  contract: string;
  guardians: InstanceGuardian[];
  machines: {
    version: 1;
    /** `url` is null for a run of four processes on one computer. `jobs`: added after the run, when the pages of its jobs are known. */
    run: { repository: string; id: string; attempt: string; url: string | null; commit: string; jobs?: { name: string; url: string }[] };
    board: string;
    startedAt: string;
    finishedAt: string;
    systems: { index: number; address: string; os: string }[];
    coordinator: string;
    authority: string;
    warrant: number;
    /** Stroops: what the authority opened, and what the sender's own wallet says. */
    opened: { transfer: string; amount: string; senderBalance: string; walletAmount: string; walletBalance: string };
    transactions: MachineTx[];
  };
}

export const NOT_SHOWN = [
  "The ledger shows three accounts, not three machines. That each address was made on a given runner is what the public job log says, and GitHub keeps logs for a limited time.",
  "The three runners follow one script from one repository and belong to one company: this is not three independent people. The project's reference instance, held by three people on their own computers, is the evidence for that.",
];

const CEREMONY = ["post_dkg", "post_dkg_shares", "confirm_dkg"];
const POSSESSION = ["pop_commit", "pop_respond"];
/** The calls that decide and deliver: a checked warrant's delivery is eight deliver_item, an ordinary one's is one deliver. */
const decisionOf = (r: MachinesRecord): [string, string] => ["approve", r.machines.transactions.some((t) => t.fn === "deliver_item") ? "deliver_item" : "deliver"];

/** Whether the contract's transactions of a run are all there: the ceremony, two whole deliveries and what publishes them. */
export function wholeRun(fns: readonly string[]): boolean {
  const count = (fn: string) => fns.filter((f) => f === fn).length;
  if (count("confirm_dkg") < 3) return false;
  return count("open_checked_warrant") > 0 ? count("deliver_item") >= 2 * MAX_ITEMS && count("reveal_scope") >= 1 : count("deliver") >= 2 && count("publish_delivery") >= 2;
}

/** The absolute path of a record to write; its folder is made now, not found missing when the run ends. */
export function recordPlace(path: string): string {
  const out = resolve(path);
  mkdirSync(dirname(out), { recursive: true });
  return out;
}

export function parseRecord(json: unknown, source: string): MachinesRecord {
  const inst = parseInstance(json, source);
  const r = json as MachinesRecord;
  const bad = (what: string): Error => new Error(`${source}: ${what}`);
  if (!inst.deployed) throw bad("no contract");
  const m = r.machines;
  if (m?.version !== 1) throw bad("not a record of a three-machines run");
  if (m.run?.url !== null && !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+(\/attempts\/\d+)?$/.test(String(m.run?.url))) throw bad("the run has no GitHub Actions address");
  const page = (m.run.url ?? "").replace(/\/attempts\/\d+$/, "");
  for (const j of m.run.jobs ?? []) if (!/^[\w ]+$/.test(j.name) || !page || !j.url.startsWith(`${page}/job/`) || !/^\d+$/.test(j.url.slice(page.length + 5))) throw bad("a job is not one of the run's");
  if (!Array.isArray(m.systems) || m.systems.length !== 3) throw bad("not three machines");
  m.systems.forEach((s, i) => {
    if (s.index !== i + 1 || s.address !== inst.guardians[i]!.address) throw bad(`machine ${i + 1} is not guardian ${i + 1} of the instance`);
    if (typeof s.os !== "string" || !s.os || s.os !== plain(s.os)) throw bad(`machine ${i + 1} has no plain operating system name`);
  });
  if (!Number.isSafeInteger(m.warrant) || m.warrant < 1) throw bad("no warrant id");
  if (!StrKey.isValidEd25519PublicKey(m.coordinator) || !StrKey.isValidEd25519PublicKey(m.authority)) throw bad("the coordinator or the authority is not an account");
  if (!Array.isArray(m.transactions) || m.transactions.length === 0) throw bad("no transactions");
  for (const t of m.transactions) {
    if (!/^[0-9a-f]{64}$/.test(t.hash) || !Number.isSafeInteger(t.ledger) || !StrKey.isValidEd25519PublicKey(t.source) || !/^[\w ]+$/.test(t.fn) || !/^[\w ]+$/.test(t.who) || (t.envelope !== undefined && !/^[A-Za-z0-9+/]+=*$/.test(t.envelope))) throw bad("a transaction is not in the form the run writes");
  }
  return r;
}

/** The committed record of a run on GitHub. */
export const machinesRecordPath = (root = REPO_ROOT): string => join(root, "reference", "machines-testnet.json");
export const readMachinesRecord = (path: string): MachinesRecord => parseRecord(JSON.parse(readFileSync(path, "utf8")), path);

/** The addresses the three guardian jobs printed, "G...,G...,G..." in order. */
export function parseExpected(text: string): Map<number, string> {
  const parts = text.split(",").map((s) => s.trim());
  if (parts.length !== 3 || !parts.every((p) => StrKey.isValidEd25519PublicKey(p))) throw new Error("--expect needs the three addresses the guardian jobs printed, in order, separated by commas");
  return new Map(parts.map((p, i) => [i + 1, p]));
}

// ---------------------------------------------------------------- the check

/** What the check reads (the testnet; a fake in tests). */
export interface MachinesPort {
  guardians(): Promise<{ index: number; address: string }[]>;
  warrant(id: number): Promise<{ approvals: number[]; delivered: number[] } | null>;
  /** A transaction from the RPC, or null when it has it no longer (after about 7 days). */
  tx(hash: string): Promise<{ source: string; fn: string; contract?: string; ledger: number } | null>;
  /** The same from the network's history archives. */
  history(txs: RecordedTx[]): Promise<HistoryReport>;
}

const sameSet = (a: readonly number[], b: readonly number[]): boolean => [...a].sort().join() === [...b].sort().join();

const line = (good: boolean, ok: string, fail: string): CheckLine => ({ verdict: good ? "ok" : "fail", text: good ? ok : fail });

/** The guardians whose own account sent `fn`, in the record. */
const sendersOf = (r: MachinesRecord) => (fn: string): number[] => GUARDIANS.filter((i) => r.machines.transactions.some((t) => t.source === r.guardians[i - 1]!.address && t.fn === fn));

/** The steps a whole run must have, and the opening, as the record gives them. */
function stepLines(r: MachinesRecord): CheckLine[] {
  const senders = sendersOf(r);
  const signers = senders(POSSESSION[0]!);
  const o = r.machines.opened;
  return [
    ...GUARDIANS.map((i) => {
      const missing = CEREMONY.filter((f) => !senders(f).includes(i));
      return line(missing.length === 0, `guardian ${i} has its three ceremony transactions (${CEREMONY.join(", ")})`, `guardian ${i} has no ${missing.join(", ")} transaction in the record`);
    }),
    line(signers.length === 2 && sameSet(signers, senders(POSSESSION[1]!)), `guardians ${signers.join(" and ")} proved possession of the key together (${POSSESSION.join(", ")})`, "the record does not show two guardians proving possession of the key"),
    line(o.amount === o.walletAmount && o.senderBalance === o.walletBalance, `as recorded, the authority opened ${xlm(o.amount)} XLM and the sender's wallet says the same`, "the recorded opening is not what the sender's wallet says"),
  ];
}

/** Why a recorded transaction is not the signed one its hash names, or null. */
function envelopeProblem(t: MachineTx, contract: string): string | null {
  if (!t.envelope) return "the record has no envelope for it";
  try {
    const tx = TransactionBuilder.fromXDR(t.envelope, TESTNET.passphrase);
    const inner = tx instanceof FeeBumpTransaction ? tx.innerTransaction : tx;
    const d = describeEnvelope(tx.toEnvelope());
    if (tx.hash().toString("hex") !== t.hash) return "its envelope hashes to another transaction";
    if (d.contract !== contract || d.fn !== t.fn || d.source !== t.source) return `its envelope is ${d.fn} on ${d.contract ?? "no contract"} from ${d.source}`;
    const key = Keypair.fromPublicKey(t.source);
    return inner.signatures.some((s) => key.verify(inner.hash(), s.signature())) ? null : `it carries no signature of ${t.source}`;
  } catch (err) {
    return `its envelope does not decode (${errorMessage(err)})`;
  }
}

/**
 * The record alone, no network: each transaction is one its account signed,
 * a call to this contract, and the run has every step. That they are in the
 * ledger, and that the contract has these guardians, only checkMachines says.
 */
export function machinesRecordChecks(r: MachinesRecord): CheckLine[] {
  const senders = sendersOf(r);
  const decision = decisionOf(r);
  const [approved, delivered] = decision.map(senders) as [number[], number[]];
  return [
    ...stepLines(r),
    line(approved.length === 2 && sameSet(approved, delivered), `guardians ${approved.join(" and ")} approved warrant ${r.machines.warrant} and delivered${decision[1] === "deliver_item" ? ", each part checked by the contract when it was posted" : ""}`, `approvals of [${approved.join(",")}] and deliveries of [${delivered.join(",")}] in the record, not two guardians that did both`),
    ...r.machines.transactions.map((t) => {
      const why = envelopeProblem(t, r.contract);
      return line(why === null, `${t.fn}: signed by ${t.who}, ${t.source}, and hashes to ${t.hash}`, `${t.fn} of ${t.who} (${t.hash}): ${why}`);
    }),
  ];
}

/**
 * The record against the testnet: the contract's guardians are the recorded
 * addresses, and each guardian's own account sent its ceremony, approval and
 * delivery transactions. `expected`: the addresses the jobs printed.
 */
export async function checkMachines(r: MachinesRecord, p: MachinesPort, expected?: Map<number, string>): Promise<CheckLine[]> {
  const out: CheckLine[] = [];
  const add = (good: boolean, ok: string, fail: string, tx?: string) => out.push({ verdict: good ? "ok" : "fail", text: good ? ok : fail, ...(tx ? { tx } : {}) });
  const chain = await p.guardians();
  const os = (i: number) => r.machines.systems[i - 1]!.os;
  for (const g of r.guardians) {
    const on = chain.length === 3 && chain.find((x) => x.index === g.index)?.address === g.address;
    add(on, `guardian ${g.index} of the contract is ${g.address}, announced from ${os(g.index)}`, `guardian ${g.index} of the contract is not ${g.address}`);
    if (!expected) continue;
    const said = expected.get(g.index);
    add(said === g.address, `guardian ${g.index}: the same address its own job printed`, `guardian ${g.index}: its own job printed ${said ?? "nothing"}, not ${g.address}`);
  }

  out.push(...stepLines(r));
  const txs = r.machines.transactions;
  const senders = sendersOf(r);
  const w = await p.warrant(r.machines.warrant);
  if (!w) add(false, "", `the contract has no warrant ${r.machines.warrant}`);
  else {
    const said = [w.approvals, w.delivered];
    decisionOf(r).forEach((fn, k) => {
      const have = senders(fn);
      add(have.length >= 2 && sameSet(have, said[k]!), `warrant ${r.machines.warrant}: ${fn} came from guardians ${have.join(" and ")}, as the contract says`, `warrant ${r.machines.warrant}: the contract counts ${fn} from guardians [${said[k]!.join(",")}], the record has transactions of [${have.join(",")}]`);
    });
  }

  const old: MachineTx[] = [];
  for (const t of txs) {
    const live = await p.tx(t.hash);
    if (!live) {
      old.push(t);
      continue;
    }
    const good = live.source === t.source && live.fn === t.fn && live.contract === r.contract;
    add(good, `${t.fn} was sent by ${t.who}, ${t.source} (${t.hash})`, `${t.hash} is ${live.fn} on ${live.contract ?? "no contract"} sent by ${live.source}, not ${t.fn} sent by ${t.source}`, t.hash);
  }
  if (old.length > 0) {
    // The RPC forgets transactions after about 7 days; the history archives keep them until the testnet is reset.
    let report: HistoryReport | null = null;
    let why = "the archives gave no answer for it";
    try {
      report = await p.history(old.map((t) => ({ hash: t.hash, ledger: t.ledger, contract: r.contract, fn: t.fn, source: t.source, label: t.who })));
    } catch (err) {
      why = errorMessage(err);
    }
    for (const t of old) {
      const h = report?.results.find((x) => x.tx.hash === t.hash);
      if (h?.status === "confirmed") add(true, `${t.fn} was sent by ${t.who}, ${t.source} (${t.hash}, from the history archives)`, "", t.hash);
      else out.push({ verdict: !h || h.status === "unchecked" ? "unchecked" : "fail", text: `${t.fn} of ${t.who} (${t.hash}): ${h?.why || why}`, tx: t.hash });
    }
  }
  return out;
}

export const exitCode = (lines: readonly CheckLine[]): number => (lines.some((l) => l.verdict === "fail") ? 1 : lines.some((l) => l.verdict === "unchecked") ? 3 : 0);

/** The record as the page GitHub shows for the run. Every string is an address, a hash, a number or plain(). */
export function summaryMarkdown(r: MachinesRecord): string[] {
  const m = r.machines;
  return [
    m.run.url ? "## Three machines, one key" : "## Three guardians, one key",
    "",
    `Contract [${r.contract}](${explorerContract(r.contract)}) on the Stellar testnet, ${m.run.url ? `[this run](${m.run.url})` : "four processes on one computer"}.`,
    "",
    "| Guardian | Operating system | Address |",
    "|---|---|---|",
    ...m.systems.map((s) => `| ${s.index} | ${s.os} | [${s.address}](${explorerAccount(s.address)}) |`),
    "",
    `The authority opened warrant ${m.warrant}: ${xlm(m.opened.amount)} XLM, and ${xlm(m.opened.senderBalance)} XLM left to the sender. The sender's own wallet says ${xlm(m.opened.walletAmount)} and ${xlm(m.opened.walletBalance)}.`,
    "",
    "| Who | What | Transaction |",
    "|---|---|---|",
    ...m.transactions.map((t) => `| ${t.who} | \`${t.fn}\` | [${t.hash}](${explorerTx(t.hash)}) |`),
    "",
    "What this does not show:",
    "",
    ...NOT_SHOWN.map((s) => `- ${s}`),
    "",
  ];
}

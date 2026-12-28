/**
 * Recorded transactions against the Stellar network's own history archives.
 *
 * The testnet RPC forgets transactions after about 7 days; the history
 * archives the SDF's validators publish keep every ledger until the testnet is
 * reset. For each recorded transaction (hash and ledger) this downloads the
 * files of its checkpoint from two archives, a third when one cannot be read,
 * requires that they agree, and checks that:
 *   - the hash is in the result set of the recorded ledger, with a success
 *     (for a fee bump, of the inner transaction), or with a failure when the
 *     record says that the transaction failed;
 *   - an envelope of that ledger hashes to it under the testnet passphrase,
 *     and calls the recorded contract and function when the record names them
 *     (for a deploy, creates the recorded contract id).
 *
 * What it does not establish: the archives hold envelopes and results, not
 * transaction meta, so contract events, return values and contract error codes
 * are not confirmed here (a failure is only known by its result code, such as
 * invokeHostFunctionTrapped). The three archives are all run by the SDF, and
 * the ledger header chain is not recomputed: this trusts what the SDF
 * publishes, and no longer this repository, for these transactions.
 *
 * Layout: a checkpoint is 64 ledgers and is named by its last one (seq | 63);
 * <base>/<category>/aa/bb/cc/<category>-aabbccdd.xdr.gz, with aabbccdd that
 * ledger in hex, is a gzip of XDR records, each after 4 bytes of length with
 * the high bit set. A ledger with no transactions has no record.
 */

import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { gunzipSync } from "node:zlib";

import { StrKey, hash, scValToNative, xdr } from "@stellar/stellar-sdk";
import { TESTNET, errorMessage } from "@warrant/chain";

import type { ArchiveFile } from "../../guardian/src/archive.js";
import type { RefusedPartJson } from "./snapshot.js";
import type { CheckLine } from "./checks.js";
import type { InstanceInfo } from "./collect.js";
import type { InstanceLog } from "./instance-log.js";
import { describeEnvelope } from "./live.js";

// CommonJS and without typings; the reader decodes a value that does not end where the bytes do.
const { XdrReader } = createRequire(import.meta.url)("@stellar/js-xdr") as { XdrReader: new (source: Buffer) => unknown };

export interface HistoryArchive {
  name: string;
  base: string;
}

/** The SDF's three testnet archives. */
export const HISTORY_ARCHIVES: readonly HistoryArchive[] = ["core_testnet_001", "core_testnet_002", "core_testnet_003"].map((name) => ({ name, base: `https://history.stellar.org/prd/core-testnet/${name}` }));

/** How many archives must have been read, and agree. */
const REQUIRED = 2;

export interface RecordedTx {
  /** Transaction hash, hex (for a fee bump, the fee bump's). */
  hash: string;
  ledger: number;
  /** `ledger` is only the first ledger it can be in: the rest of that ledger's checkpoint is searched. */
  ledgerIsLowerBound?: boolean;
  /** Default "success". */
  expected?: "success" | "failed";
  /** The contract it must call; with fn "create contract", the one it must create. */
  contract?: string;
  /** The function it must call, or "create contract". */
  fn?: string;
  /** The account that must have sent it (the inner transaction's, for a fee bump). */
  source?: string;
  label?: string;
}

/**
 * confirmed: the archives read agree with the record. contradicted: they agree
 * with each other and not with the record. disagree: they differ from each
 * other. unchecked: fewer than two could be read, or the ledger is not known.
 */
export type HistoryStatus = "confirmed" | "contradicted" | "disagree" | "unchecked";

export interface HistoryResult {
  tx: RecordedTx;
  status: HistoryStatus;
  /** Why it is not confirmed ("" when it is). */
  why: string;
  /** The ledger it was found in, its result code, and what its envelope does. */
  ledger?: number;
  code?: string;
  call?: { fn: string; contract?: string };
  /** The archives read. */
  archives: string[];
  /** The archives that could not be read (no answer, no such file, a file that does not decode). */
  unavailable: { archive: string; why: string }[];
}

export interface HistoryReport {
  results: HistoryResult[];
  /** Bytes downloaded. */
  bytes: number;
}

export type HistoryFetch = (url: string, init: { signal: AbortSignal }) => Promise<Pick<Response, "ok" | "status" | "arrayBuffer">>;

export interface HistoryOptions {
  fetch?: HistoryFetch;
  archives?: readonly HistoryArchive[];
  timeoutMs?: number;
}

export const checkpointOf = (ledger: number): number => (Math.floor(ledger / 64) + 1) * 64 - 1;

type Category = "transactions" | "results";

export function historyUrl(base: string, category: Category | "ledger", checkpoint: number): string {
  const h = checkpoint.toString(16).padStart(8, "0");
  return `${base}/${category}/${h.slice(0, 2)}/${h.slice(2, 4)}/${h.slice(4, 6)}/${category}-${h}.xdr.gz`;
}

/** The records of a checkpoint file, still encoded. */
export function streamOf(gz: Buffer): Buffer[] {
  const raw = gunzipSync(gz, { maxOutputLength: 1 << 30 });
  const out: Buffer[] = [];
  for (let at = 0; at < raw.length; ) {
    const mark = at + 8 <= raw.length ? raw.readUInt32BE(at) : 0;
    const end = at + 4 + (mark & 0x7fffffff);
    if (mark < 0x80000004 || end > raw.length) throw new Error("not a stream of XDR records");
    out.push(raw.subarray(at + 4, end));
    at = end;
  }
  return out;
}

/** The records of a transactions or results file by ledger: both kinds of entry start with the ledger's number. */
const recordsOf = (gz: Buffer): Map<number, Buffer> => new Map(streamOf(gz).map((r) => [r.readUInt32BE(0), r]));

export function envelopesOf(e: xdr.TransactionHistoryEntry): xdr.TransactionEnvelope[] {
  if (e.ext().switch() === 0) return e.txSet().txes();
  return (e.ext().value() as xdr.GeneralizedTransactionSet).value().phases().flatMap((p) => {
    const v = p.value();
    return Array.isArray(v) ? v.flatMap((c) => c.value().txes()) : v.executionStages().flat(2);
  });
}

const NETWORK_ID = hash(Buffer.from(TESTNET.passphrase));

/** The transaction hash of an envelope: the network, the envelope's type and the transaction, without its signatures. */
export function envelopeHash(env: xdr.TransactionEnvelope): string {
  const type = Buffer.alloc(4);
  type.writeInt32BE((env.switch().name === "envelopeTypeTxFeeBump" ? xdr.EnvelopeType.envelopeTypeTxFeeBump() : xdr.EnvelopeType.envelopeTypeTx()).value);
  // A V0 transaction is hashed as a V1 one, whose source account starts with its key type (0, ed25519).
  const v0 = env.switch().name === "envelopeTypeTxV0" ? [Buffer.alloc(4)] : [];
  return hash(Buffer.concat([NETWORK_ID, type, ...v0, env.value().tx().toXDR()])).toString("hex");
}

/**
 * The envelope of a transaction in a ledger's record. When the record does not decode (a transaction of somebody else
 * uses a type this SDK does not know, such as CAP-85's external reference), the envelope is looked for at every offset
 * where one can start. That is as sound: what identifies it is that it hashes to the transaction. Not found then, the
 * record counts as not read.
 */
function findEnvelope(record: Buffer, txHash: string): xdr.TransactionEnvelope | undefined {
  let entry: xdr.TransactionHistoryEntry;
  try {
    entry = xdr.TransactionHistoryEntry.fromXDR(record);
  } catch (err) {
    for (let at = 0; at + 4 <= record.length; at += 4) {
      if (![0, 2, 5].includes(record.readInt32BE(at))) continue; // V0, V1, fee bump
      try {
        const env = xdr.TransactionEnvelope.read(new XdrReader(record.subarray(at)) as unknown as Buffer);
        if (envelopeHash(env) === txHash) return env;
      } catch {
        // no envelope starts here
      }
    }
    throw err;
  }
  return envelopesOf(entry).find((e) => envelopeHash(e) === txHash);
}

/**
 * Every envelope of a ledger's record, by its transaction's hash, and the bytes that are none of them. A record that
 * does not decode is searched as findEnvelope does; what it holds and this SDK cannot read is then in `rest`.
 */
export function envelopesByHash(record: Buffer, hashes: ReadonlySet<string>): { found: Map<string, xdr.TransactionEnvelope>; rest: Buffer[] } {
  const found = new Map<string, xdr.TransactionEnvelope>();
  try {
    for (const env of envelopesOf(xdr.TransactionHistoryEntry.fromXDR(record))) found.set(envelopeHash(env), env);
    return { found, rest: [] };
  } catch {
    found.clear();
  }
  const rest: Buffer[] = [];
  let from = 0;
  for (let at = 0; at + 4 <= record.length; ) {
    let length = 0;
    if ([0, 2, 5].includes(record.readInt32BE(at))) {
      try {
        const env = xdr.TransactionEnvelope.read(new XdrReader(record.subarray(at)) as unknown as Buffer);
        const h = envelopeHash(env);
        if (hashes.has(h)) {
          found.set(h, env);
          length = env.toXDR().length;
        }
      } catch {
        // no envelope starts here
      }
    }
    if (length > 0) {
      rest.push(record.subarray(from, at));
      from = at + length;
    }
    at += length || 4;
  }
  rest.push(record.subarray(from));
  return { found, rest };
}

/** describeEnvelope, with the id of the contract a deploy creates. */
function callOf(env: xdr.TransactionEnvelope): { fn: string; contract?: string } {
  if (env.switch().name === "envelopeTypeTxV0") return { fn: "a V0 transaction" };
  const d = describeEnvelope(env);
  if (d.fn !== "create contract") return { fn: d.fn, ...(d.contract ? { contract: d.contract } : {}) };
  const tx = env.switch().name === "envelopeTypeTxFeeBump" ? env.feeBump().tx().innerTx().v1().tx() : env.v1().tx();
  const create = tx.operations()[0]!.body().invokeHostFunctionOp().hostFunction().value() as xdr.CreateContractArgs | xdr.CreateContractArgsV2;
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({ networkId: NETWORK_ID, contractIdPreimage: create.contractIdPreimage() }));
  return { fn: d.fn, contract: StrKey.encodeContract(hash(preimage.toXDR())) };
}

/** Whether a result is a success, and its code with the first operation's when it failed. */
export function outcomeOf(r: xdr.TransactionResult): { success: boolean; code: string } {
  const code = r.result().switch().name;
  if (code === "txSuccess" || code === "txFeeBumpInnerSuccess") return { success: true, code };
  const names: string[] = [code];
  const inner = code === "txFeeBumpInnerFailed" ? r.result().innerResultPair().result().result() : r.result();
  if (inner !== r.result()) names.push(inner.switch().name);
  if (inner.switch().name === "txFailed") {
    const op = (inner.value() as xdr.OperationResult[]).find((o) => o.switch().name !== "opInner" || !/Success$/.test(o.tr().value().switch().name));
    if (op) names.push(op.switch().name === "opInner" ? op.tr().value().switch().name : op.switch().name);
  }
  return { success: false, code: names.join(", ") };
}

/** What one archive says of one transaction. `digest`: of the ledger's two records, so that archives are compared on all of them. */
interface Observation {
  ledger?: number;
  digest?: string;
  success?: boolean;
  code?: string;
  /** Null: no envelope of the ledger hashes to the transaction. */
  call?: { fn: string; contract?: string } | null;
  source?: string;
}

type Checkpoint = Record<Category, Map<number, Buffer>>;

function observe(files: Checkpoint, tx: RecordedTx): Observation {
  const ledgers = tx.ledgerIsLowerBound ? [...files.results.keys()].filter((n) => n >= tx.ledger).sort((a, b) => a - b) : [tx.ledger];
  let digest: string | undefined;
  for (const ledger of ledgers) {
    const results = files.results.get(ledger);
    if (!results) continue;
    const transactions = files.transactions.get(ledger);
    digest = createHash("sha256").update(results).update(transactions ?? "").digest("hex");
    const pair = xdr.TransactionHistoryResultEntry.fromXDR(results).txResultSet().results().find((p) => p.transactionHash().toString("hex") === tx.hash);
    if (!pair) continue;
    const env = transactions ? findEnvelope(transactions, tx.hash) : undefined;
    return { ledger, digest, ...outcomeOf(pair.result()), call: env ? callOf(env) : null, ...(env && env.switch().name !== "envelopeTypeTxV0" ? { source: describeEnvelope(env).source } : {}) };
  }
  return digest === undefined ? {} : { digest };
}

const describeCall = (c: { fn?: string; contract?: string }): string => `${c.fn ?? "a call"}${c.contract ? ` on ${c.contract}` : ""}`;

/** The archives' common answer against the record. */
function judge(tx: RecordedTx, o: Observation): Pick<HistoryResult, "status" | "why"> {
  const no = (why: string) => ({ status: "contradicted" as const, why });
  if (o.ledger === undefined) {
    if (tx.ledgerIsLowerBound) return { status: "unchecked", why: `its ledger was not recorded, and it is not in ledgers ${tx.ledger} to ${checkpointOf(tx.ledger)}` };
    return no(`it is not in the results of ledger ${tx.ledger} (the record is wrong, or the testnet was reset since)`);
  }
  const failed = tx.expected === "failed";
  if (o.success === failed) return no(failed ? `it succeeded on chain (${o.code}), and the record says it failed` : `it failed on chain (${o.code})`);
  if (!o.call) return no(`no envelope of ledger ${o.ledger} hashes to it`);
  if (tx.source !== undefined && tx.source !== o.source) return no(`it was sent by ${o.source ?? "an account not read"}, not by ${tx.source}`);
  if ((tx.fn !== undefined && tx.fn !== o.call.fn) || (tx.contract !== undefined && tx.contract !== o.call.contract)) return no(`its envelope is ${describeCall(o.call)}, not ${describeCall(tx)}`);
  return { status: "confirmed", why: "" };
}

/** Checks recorded transactions against the network's history archives. Read-only GETs; an archive that cannot be read is reported, never thrown. */
export async function checkHistory(txs: readonly RecordedTx[], opts: HistoryOptions = {}): Promise<HistoryReport> {
  const get: HistoryFetch = opts.fetch ?? fetch;
  const archives = opts.archives ?? HISTORY_ARCHIVES;
  let bytes = 0;
  const download = async (a: HistoryArchive, category: Category, checkpoint: number): Promise<Map<number, Buffer>> => {
    const res = await get(historyUrl(a.base, category, checkpoint), { signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000) });
    if (res.status === 404) throw new Error(`no ${category} file for checkpoint ${checkpoint} (not published yet, or the testnet was reset)`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = Buffer.from(await res.arrayBuffer());
    bytes += body.length;
    return recordsOf(body);
  };
  // Each checkpoint is downloaded once per archive, however many transactions are in it.
  const cache = new Map<string, Promise<Checkpoint>>();
  const filesOf = (a: HistoryArchive, checkpoint: number): Promise<Checkpoint> => {
    const key = `${a.name}/${checkpoint}`;
    let p = cache.get(key);
    if (!p) {
      p = Promise.all([download(a, "results", checkpoint), download(a, "transactions", checkpoint)]).then(([results, transactions]) => ({ results, transactions }));
      cache.set(key, p);
    }
    return p;
  };
  const check = async (tx: RecordedTx): Promise<HistoryResult> => {
    const read: { archive: string; o: Observation }[] = [];
    const unavailable: HistoryResult["unavailable"] = [];
    const ask = async (a: HistoryArchive) => {
      try {
        read.push({ archive: a.name, o: observe(await filesOf(a, checkpointOf(tx.ledger)), tx) });
      } catch (err) {
        unavailable.push({ archive: a.name, why: errorMessage(err) });
      }
    };
    await Promise.all(archives.slice(0, REQUIRED).map(ask));
    for (const a of archives.slice(REQUIRED)) if (read.length < REQUIRED) await ask(a);
    const base = { tx, archives: read.map((r) => r.archive).sort(), unavailable };
    if (read.length < REQUIRED) return { ...base, status: "unchecked", why: `${read.length} of the ${REQUIRED} archives needed could be read` };
    const o = read[0]!.o;
    if (read.some((r) => JSON.stringify(r.o) !== JSON.stringify(o))) {
      const says = (r: (typeof read)[number]) => `${r.archive} says ${r.o.ledger === undefined ? "it is not there" : `${r.o.code} in ledger ${r.o.ledger}, ${r.o.call ? describeCall(r.o.call) : "no envelope"}`} (records ${r.o.digest?.slice(0, 12) ?? "none"})`;
      return { ...base, status: "disagree", why: `the archives disagree: ${read.map(says).join("; ")}` };
    }
    return { ...base, ...judge(tx, o), ...(o.ledger !== undefined ? { ledger: o.ledger, code: o.code! } : {}), ...(o.call ? { call: o.call } : {}) };
  };
  const results = await Promise.all(txs.map(check));
  return { results, bytes };
}

/** The report as verify's lines: ok, FAIL (contradicted or disagreeing) or SKIP (not checked), and what the check does not cover. */
export function historyLines(report: HistoryReport): CheckLine[] {
  if (report.results.length === 0) return [{ verdict: "unchecked", text: "history archives: no transaction is recorded for this instance, so nothing was checked against them" }];
  const lines = report.results.map((r): CheckLine => {
    const what = `transaction ${r.tx.hash}${r.tx.label ? ` (${r.tx.label})` : ""}`;
    const missing = r.unavailable.map((u) => `; ${u.archive} not used: ${u.why}`).join("");
    if (r.status === "confirmed") {
      const outcome = r.tx.expected === "failed" ? `failed as recorded (${r.code})` : "succeeded";
      return { verdict: "ok", text: `${what} ${outcome} in ledger ${r.ledger}; its envelope hashes to it: ${describeCall(r.call!)} (${r.archives.join(" and ")} agree${missing})`, tx: r.tx.hash };
    }
    return { verdict: r.status === "unchecked" ? "unchecked" : "fail", text: `${what}: ${r.why}${missing}`, tx: r.tx.hash };
  });
  lines.push({
    verdict: "info",
    text: `read from the SDF's history archives (${(report.bytes / 1e6).toFixed(1)} MB), kept until the testnet is reset; they hold envelopes and results, not contract events and contract error codes, which this does not confirm`,
  });
  return lines;
}

/** The function of the token behind each event it emits, except transfer: its envelope is in the event archive. */
const EVENT_FN: Record<string, string> = { register: "register", deposit: "deposit", merge: "merge", withdraw: "withdraw" };

/** Every transaction recorded for an instance: its deploy and its grant (the instance file), those of its token's event archive, those of the contract itself (instance-log.ts), and the failed ones that carry a refused part (refused.ts). */
export function recordedTransactions(info: InstanceInfo, archive: ArchiveFile | null, log: InstanceLog | null = null, refused: readonly RefusedPartJson[] = []): RecordedTx[] {
  const out: RecordedTx[] = [];
  if (info.deployedLedger !== undefined) {
    if (info.deployTx) out.push({ hash: info.deployTx, ledger: info.deployedLedger, contract: info.contract, fn: "create contract", label: "deploy" });
    // The file has no ledger for the grant: the operator sends it right after the deploy.
    if (info.grantTx) out.push({ hash: info.grantTx, ledger: info.deployedLedger, ledgerIsLowerBound: true, contract: info.registry, fn: "grant_role", label: "registry role" });
  }
  const seen = new Set<string>();
  const failed = new Set<string>();
  for (const e of archive !== null && archive.token === info.token ? archive.events : []) {
    if (seen.has(e.txHash)) continue;
    seen.add(e.txHash);
    const name = String(scValToNative(xdr.ScVal.fromXDR(e.topic[0]!, "base64")));
    const envelope = archive!.envelopes[e.txHash];
    const fn = envelope ? describeEnvelope(xdr.TransactionEnvelope.fromXDR(envelope, "base64")).fn : EVENT_FN[name];
    out.push({ hash: e.txHash, ledger: e.ledger, contract: info.token, ...(fn ? { fn } : {}), label: `${name} event` });
  }
  for (const t of log !== null && log.contract === info.contract ? log.transactions : []) {
    if (seen.has(t.hash)) continue;
    seen.add(t.hash);
    if (t.outcome === "failed") failed.add(t.hash);
    out.push({ hash: t.hash, ledger: t.ledger, expected: t.outcome, ...(t.contract ? { contract: t.contract } : {}), ...(t.fn ? { fn: t.fn } : {}), label: t.outcome === "failed" ? "recorded as failed" : t.events.join(" and ") });
  }
  for (const p of refused) {
    if (!p.signed) continue; // nothing shows it is of the guardian: verify says it was not checked
    // One recorded as a success is asked about again: Horizon says it failed, and the archives settle which it was.
    if (failed.has(p.tx)) continue;
    failed.add(p.tx);
    out.push({ hash: p.tx, ledger: p.ledger, expected: "failed", contract: info.contract, fn: "deliver_item", source: p.account, label: "a refused part, as Horizon lists it" });
  }
  return out;
}

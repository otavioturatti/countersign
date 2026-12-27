/**
 * The check against the network's history archives (src/history.ts) on small
 * checkpoint files built here, and its wiring in npm run verify. No network:
 * the fetch function is a fake. One live test, only with WARRANT_LIVE_HISTORY=1.
 */

import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";

import { Account, Address, Asset, FeeBumpTransaction, Keypair, Operation, StrKey, TransactionBuilder, xdr, type Transaction } from "@stellar/stellar-sdk";
import { TESTNET, loadInstance } from "@warrant/chain";

import { loadArchive, type ArchiveFile } from "../../guardian/src/archive.js";
import type { InstanceInfo, InstanceReader } from "../src/collect.js";
import { HISTORY_ARCHIVES, checkHistory, checkpointOf, historyLines, historyUrl, recordedTransactions, streamOf, type HistoryFetch, type RecordedTx } from "../src/history.js";
import { REPO_ROOT } from "../src/infra.js";
import { instanceLogPath, loadInstanceLog, sealInstanceLog, type InstanceLog } from "../src/instance-log.js";
import { infoOf } from "../src/live.js";
import { parseVerifyArgs, runVerify, type VerifyDeps } from "../src/verify.js";
import { quorumOnly, scenario } from "./helpers.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

const SOURCE = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7));
const TOKEN = StrKey.encodeContract(Buffer.alloc(32, 1));
const OTHER = StrKey.encodeContract(Buffer.alloc(32, 2));
const LEDGER = 1000; // checkpoint 1023, 0x3ff

let sequence = 1;
function build(op: xdr.Operation): Transaction {
  const t = new TransactionBuilder(new Account(SOURCE.publicKey(), String(sequence++)), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(0).build();
  t.sign(SOURCE);
  return t;
}
const call = (contract = TOKEN, fn = "register") => build(Operation.invokeContractFunction({ contract, function: fn, args: [] }));
const hashOf = (t: Transaction | FeeBumpTransaction) => t.hash().toString("hex");

interface Entry {
  tx: Transaction | FeeBumpTransaction;
  failed?: boolean;
  /** Left out of the results, or of the transaction set. */
  noResult?: boolean;
  noEnvelope?: boolean;
}

const invokeResult = (failed: boolean) => {
  const r = failed ? xdr.InvokeHostFunctionResult.invokeHostFunctionTrapped() : xdr.InvokeHostFunctionResult.invokeHostFunctionSuccess(Buffer.alloc(32));
  return [xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(r))];
};
const fee = () => new xdr.Int64(100);

function resultPair(e: Entry): xdr.TransactionResultPair {
  const failed = e.failed ?? false;
  let result: xdr.TransactionResultResult;
  if (e.tx instanceof FeeBumpTransaction) {
    const inner = new xdr.InnerTransactionResult({
      feeCharged: fee(),
      result: failed ? xdr.InnerTransactionResultResult.txFailed(invokeResult(true)) : xdr.InnerTransactionResultResult.txSuccess(invokeResult(false)),
      ext: new xdr.InnerTransactionResultExt(0),
    });
    const pair = new xdr.InnerTransactionResultPair({ transactionHash: e.tx.innerTransaction.hash(), result: inner });
    result = failed ? xdr.TransactionResultResult.txFeeBumpInnerFailed(pair) : xdr.TransactionResultResult.txFeeBumpInnerSuccess(pair);
  } else result = failed ? xdr.TransactionResultResult.txFailed(invokeResult(true)) : xdr.TransactionResultResult.txSuccess(invokeResult(false));
  return new xdr.TransactionResultPair({ transactionHash: e.tx.hash(), result: new xdr.TransactionResult({ feeCharged: fee(), result, ext: new xdr.TransactionResultExt(0) }) });
}

/** RFC 5531 record marking, then gzip, as the archives store their files. */
function marked(records: Buffer[]): Buffer {
  return gzipSync(
    Buffer.concat(
      records.flatMap((r) => {
        const head = Buffer.alloc(4);
        head.writeUInt32BE((r.length | 0x80000000) >>> 0);
        return [head, r];
      }),
    ),
  );
}

/** The two files of one checkpoint. Fee bumps and classic transactions go in the sequential phase, the rest in the parallel one. */
function checkpoint(ledgers: Record<number, Entry[]>): { transactions: Buffer; results: Buffer } {
  const transactions: Buffer[] = [];
  const results: Buffer[] = [];
  for (const [seq, entries] of Object.entries(ledgers)) {
    const env = (bump: boolean) => entries.filter((e) => !e.noEnvelope && e.tx instanceof FeeBumpTransaction === bump).map((e) => e.tx.toEnvelope());
    const classic = xdr.TxSetComponent.txsetCompTxsMaybeDiscountedFee(new xdr.TxSetComponentTxsMaybeDiscountedFee({ baseFee: null, txes: env(true) }));
    // The typings lack the integer-switch constructors of these unions.
    const Phase = xdr.TransactionPhase as unknown as new (s: number, v: unknown) => xdr.TransactionPhase;
    const parallel = new xdr.ParallelTxsComponent({ baseFee: null, executionStages: [[env(false)]] });
    const v1 = new xdr.TransactionSetV1({ previousLedgerHash: Buffer.alloc(32), phases: [new Phase(0, [classic]), new Phase(1, parallel)] });
    const General = xdr.GeneralizedTransactionSet as unknown as new (s: number, v: unknown) => xdr.GeneralizedTransactionSet;
    const Ext = xdr.TransactionHistoryEntryExt as unknown as new (s: number, v: unknown) => xdr.TransactionHistoryEntryExt;
    transactions.push(new xdr.TransactionHistoryEntry({ ledgerSeq: Number(seq), txSet: new xdr.TransactionSet({ previousLedgerHash: Buffer.alloc(32), txes: [] }), ext: new Ext(1, new General(1, v1)) } as never).toXDR());
    const set = new xdr.TransactionResultSet({ results: entries.filter((e) => !e.noResult).map(resultPair) });
    const NoExt = xdr.TransactionHistoryResultEntryExt as unknown as new (s: number) => xdr.TransactionHistoryResultEntryExt;
    results.push(new xdr.TransactionHistoryResultEntry({ ledgerSeq: Number(seq), txResultSet: set, ext: new NoExt(0) }).toXDR());
  }
  return { transactions: marked(transactions), results: marked(results) };
}

type Files = { transactions: Buffer; results: Buffer } | "down" | "missing";

/** The three archives, in the order of HISTORY_ARCHIVES, for checkpoint 1023. */
function serve(files: [Files, Files, Files], asked: string[] = []): HistoryFetch {
  return async (url) => {
    asked.push(url);
    const f = files[HISTORY_ARCHIVES.findIndex((a) => url.startsWith(a.base))]!;
    if (f === "down") throw new Error("connect ECONNREFUSED");
    if (f === "missing") return new Response("no", { status: 404 });
    return new Response(new Uint8Array(url.includes("/transactions/") ? f.transactions : f.results));
  };
}
const same = (f: Files): [Files, Files, Files] => [f, f, f];
const rec = (tx: Transaction | FeeBumpTransaction, extra: Partial<RecordedTx> = {}): RecordedTx => ({ hash: hashOf(tx), ledger: LEDGER, contract: TOKEN, fn: "register", ...extra });
const one = async (r: RecordedTx, fetch: HistoryFetch) => (await checkHistory([r], { fetch })).results[0]!;

test("history: the checkpoint of a ledger and the path of its files", () => {
  assert.deepEqual([0, 63, 64, 1000, 6375830].map(checkpointOf), [63, 63, 127, 1023, 6375871]);
  assert.equal(historyUrl(HISTORY_ARCHIVES[0]!.base, "results", 6375871), "https://history.stellar.org/prd/core-testnet/core_testnet_001/results/00/61/49/results-006149bf.xdr.gz");
});

test("history: a successful transaction is confirmed by two archives, and the third is not asked", async () => {
  const tx = call();
  const asked: string[] = [];
  const r = await one(rec(tx), serve(same(checkpoint({ 999: [{ tx: call() }], [LEDGER]: [{ tx: call(OTHER) }, { tx }] })), asked));
  assert.equal(r.status, "confirmed", r.why);
  assert.equal(r.ledger, LEDGER);
  assert.equal(r.archives.length, 2);
  assert.equal(asked.length, 4);
  assert.ok(!asked.some((u) => u.includes("core_testnet_003")));
});

test("history: a fee bump is found under its own hash, and the call read is the inner transaction's", async () => {
  const bump = TransactionBuilder.buildFeeBumpTransaction(SOURCE, "200", call(), TESTNET.passphrase);
  bump.sign(SOURCE);
  assert.equal((await one(rec(bump), serve(same(checkpoint({ [LEDGER]: [{ tx: bump }] }))))).status, "confirmed");
  const failed = await one(rec(bump), serve(same(checkpoint({ [LEDGER]: [{ tx: bump, failed: true }] }))));
  assert.equal(failed.status, "contradicted");
  assert.match(failed.why, /failed on chain.*invokeHostFunctionTrapped/);
});

test("history: a hash absent from the recorded ledger is a contradiction, also when it is in the next ledger", async () => {
  const tx = call();
  const r = await one(rec(tx), serve(same(checkpoint({ [LEDGER]: [{ tx: call() }], [LEDGER + 1]: [{ tx }] }))));
  assert.equal(r.status, "contradicted");
  assert.match(r.why, /not in the results of ledger 1000/);
  const none = await one(rec(tx), serve(same(checkpoint({ 999: [{ tx: call() }] }))));
  assert.equal(none.status, "contradicted", "a ledger with no transactions has no record in the files");
});

test("history: with only a first possible ledger, the rest of its checkpoint is searched; not found there is unchecked", async () => {
  const tx = call();
  const files = serve(same(checkpoint({ [LEDGER]: [{ tx: call() }], [LEDGER + 1]: [{ tx }] })));
  const r = await one(rec(tx, { ledgerIsLowerBound: true }), files);
  assert.equal(r.status, "confirmed", r.why);
  assert.equal(r.ledger, LEDGER + 1);
  assert.equal((await one(rec(call(), { ledgerIsLowerBound: true }), files)).status, "unchecked");
  assert.equal((await one(rec(tx, { ledger: LEDGER + 2, ledgerIsLowerBound: true }), files)).status, "unchecked", "an earlier ledger does not count");
});

test("history: a failed result contradicts an expected success, and the reverse; expected: failed is confirmed", async () => {
  const tx = call();
  const failed = serve(same(checkpoint({ [LEDGER]: [{ tx, failed: true }] })));
  const passed = serve(same(checkpoint({ [LEDGER]: [{ tx }] })));
  const a = await one(rec(tx), failed);
  assert.equal(a.status, "contradicted");
  assert.match(a.why, /failed on chain/);
  const b = await one(rec(tx, { expected: "failed" }), passed);
  assert.equal(b.status, "contradicted");
  assert.match(b.why, /succeeded on chain/);
  const c = await one(rec(tx, { expected: "failed" }), failed);
  assert.equal(c.status, "confirmed", c.why);
  assert.equal(c.code, "txFailed, invokeHostFunctionTrapped");
});

test("history: a result whose ledger holds no envelope that hashes to it is a contradiction", async () => {
  const tx = call();
  const r = await one(rec(tx), serve(same(checkpoint({ [LEDGER]: [{ tx, noEnvelope: true }, { tx: call(), noResult: true }] }))));
  assert.equal(r.status, "contradicted");
  assert.match(r.why, /no envelope .* hashes to it/);
});

/** A checkpoint whose transactions file holds, in the same ledger, a deploy whose executable is the CAP-85 external reference (type 2), which this SDK cannot decode. */
function withExternalRef(entries: Entry[]): Files {
  const salt = Buffer.alloc(32, 0x5a);
  const deploy = build(Operation.createCustomContract({ address: Address.fromString(SOURCE.publicKey()), wasmHash: Buffer.alloc(32, 3), salt }));
  const f = checkpoint({ [LEDGER]: [{ tx: deploy }, ...entries] }) as { transactions: Buffer; results: Buffer };
  const raw = gunzipSync(f.transactions);
  // After the salt: the executable's type (0, wasm).
  const at = raw.indexOf(salt) + 32;
  assert.equal(raw.readInt32BE(at), 0);
  raw.writeInt32BE(2, at);
  assert.throws(() => xdr.TransactionHistoryEntry.fromXDR(raw.subarray(4)), /ContractExecutableType/);
  return { ...f, transactions: gzipSync(raw) };
}

// Dec 27, 2026: other people's transactions in the ledgers of two recorded runs made these files unreadable as a whole.
test("history: a ledger with someone else's transaction that the SDK cannot decode still shows the recorded one", async () => {
  const tx = call();
  const inner = call();
  const bump = TransactionBuilder.buildFeeBumpTransaction(SOURCE, "1000", inner, TESTNET.passphrase);
  bump.sign(SOURCE);
  const files = withExternalRef([{ tx }, { tx: bump }]);
  for (const t of [tx, bump]) {
    const r = await one(rec(t), serve(same(files)));
    assert.equal(r.status, "confirmed", `${r.why} ${JSON.stringify(r.unavailable)}`);
    assert.equal(r.call?.fn, "register");
  }
  // Not found among what can be read: not an answer, since it may be what cannot be read.
  const absent = await one(rec(tx), serve(same(withExternalRef([{ tx, noEnvelope: true }]))));
  assert.equal(absent.status, "unchecked");
  assert.match(absent.unavailable[0]!.why, /ContractExecutableType/);
});

test("history: another contract or another function than the recorded one is a contradiction", async () => {
  for (const tx of [call(OTHER), call(TOKEN, "deposit"), build(Operation.payment({ destination: SOURCE.publicKey(), asset: Asset.native(), amount: "1" }))]) {
    const r = await one(rec(tx), serve(same(checkpoint({ [LEDGER]: [{ tx }] }))));
    assert.equal(r.status, "contradicted");
    assert.match(r.why, new RegExp(`not register on ${TOKEN}`));
  }
  const free = call(OTHER);
  assert.equal((await one({ hash: hashOf(free), ledger: LEDGER }, serve(same(checkpoint({ [LEDGER]: [{ tx: free }] }))))).status, "confirmed", "nothing recorded, nothing compared");
});

test("history: a record that names the sender is held to the account the envelope says sent it", async () => {
  const tx = call(TOKEN);
  const f = serve(same(checkpoint({ [LEDGER]: [{ tx }] })));
  assert.equal((await one(rec(tx, { source: SOURCE.publicKey() }), f)).status, "confirmed");
  const other = await one(rec(tx, { source: Keypair.fromRawEd25519Seed(Buffer.alloc(32, 77)).publicKey() }), f);
  assert.equal(other.status, "contradicted");
  assert.match(other.why, new RegExp(`sent by ${SOURCE.publicKey()}`));
});

test("history: a deploy is held to the contract id its envelope creates", async () => {
  const tx = build(Operation.createCustomContract({ address: Address.fromString(SOURCE.publicKey()), wasmHash: Buffer.alloc(32, 3), salt: Buffer.alloc(32, 4) }));
  const f = serve(same(checkpoint({ [LEDGER]: [{ tx }] })));
  const wrong = await one(rec(tx, { fn: "create contract" }), f);
  assert.equal(wrong.status, "contradicted");
  const id = /create contract on (C[A-Z2-7]{55})/.exec(wrong.why)![1]!;
  assert.equal((await one(rec(tx, { fn: "create contract", contract: id }), f)).status, "confirmed");
});

test("history: two archives that disagree are a disagreement, never a confirmation", async () => {
  const tx = call();
  const good = checkpoint({ [LEDGER]: [{ tx }] });
  for (const bad of [checkpoint({ [LEDGER]: [{ tx, failed: true }] }), checkpoint({ [LEDGER]: [{ tx: call() }] })]) {
    const report = await checkHistory([rec(tx)], { fetch: serve([good, bad, good]) });
    assert.equal(report.results[0]!.status, "disagree");
    assert.match(historyLines(report)[0]!.text, /disagree/);
    assert.equal(historyLines(report)[0]!.verdict, "fail");
  }
});

test("history: one archive unreachable, the third stands in and the line names it; two unreachable is unchecked", async () => {
  const tx = call();
  const good = checkpoint({ [LEDGER]: [{ tx }] });
  const report = await checkHistory([rec(tx)], { fetch: serve(["down", good, good]) });
  assert.equal(report.results[0]!.status, "confirmed");
  assert.deepEqual(report.results[0]!.unavailable.map((u) => u.archive), ["core_testnet_001"]);
  assert.match(historyLines(report)[0]!.text, /core_testnet_001 not used: .*ECONNREFUSED/);
  for (const files of [["down", good, "missing"], ["down", "down", "down"]] as [Files, Files, Files][]) {
    const r = await checkHistory([rec(tx)], { fetch: serve(files) });
    assert.equal(r.results[0]!.status, "unchecked");
    assert.equal(historyLines(r)[0]!.verdict, "unchecked");
  }
});

test("history: a file that does not decode counts as an archive not read, not as an answer", async () => {
  const tx = call();
  const good = checkpoint({ [LEDGER]: [{ tx }] });
  const cut = { ...good, results: gzipSync(Buffer.from("800000ff0000", "hex")) };
  const plain = { ...good, transactions: Buffer.from("<html>") };
  const r = await one(rec(tx), serve([cut, plain, good]));
  assert.equal(r.status, "unchecked");
  assert.equal(r.unavailable.length, 2);
});

test("history: no recorded transaction is unchecked, not a pass", async () => {
  const lines = historyLines(await checkHistory([], { fetch: serve(same("down")) }));
  assert.equal(lines[0]!.verdict, "unchecked");
});

const reference = () => {
  const inst = loadInstance(join(REPO_ROOT, "reference", "testnet.json"));
  assert.ok(inst.deployed);
  return { info: infoOf(inst), archive: loadArchive(join(REPO_ROOT, "reference", "archive", `${inst.token}.json`)), log: loadInstanceLog(REPO_ROOT, inst.contract)! };
};

test("history: the reference instance's records are its deploy, its grant and every transaction of the event archive", () => {
  const { info, archive } = reference();
  const txs = recordedTransactions(info, archive);
  assert.deepEqual(txs.slice(0, 2).map((t) => [t.hash, t.contract, t.fn, t.ledgerIsLowerBound ?? false]), [
    [info.deployTx, info.contract, "create contract", false],
    [info.grantTx, info.registry, "grant_role", true],
  ]);
  assert.deepEqual(new Set(txs.slice(2).map((t) => t.hash)), new Set(archive.events.map((e) => e.txHash)));
  assert.ok(txs.slice(2).every((t) => t.contract === info.token && t.fn));
  assert.deepEqual(recordedTransactions(info, { ...archive, token: OTHER }).length, 2, "another token's archive is not this instance's");
});

test("history: the reference instance's record holds its ceremony, both warrants and the replacement, the two failures included", () => {
  const { info, archive, log } = reference();
  const txs = recordedTransactions(info, archive, log);
  assert.deepEqual(new Set(txs.map((t) => t.hash)).size, txs.length, "no transaction twice");
  const own = txs.filter((t) => log.transactions.some((x) => x.hash === t.hash));
  assert.equal(own.length, log.transactions.length);
  assert.ok(own.every((t) => t.contract === info.contract && t.fn && t.label));
  const calls = new Map<string, number>();
  for (const t of own) if (t.expected === "success") calls.set(t.fn!, (calls.get(t.fn!) ?? 0) + 1);
  // At least: a later warrant adds to the record.
  const least = { post_dkg: 3, post_dkg_shares: 3, confirm_dkg: 3, propose_authority: 1, approve_authority: 2, open_warrant: 2, approve: 4, deliver: 4, reveal_scope: 2, publish_delivery: 4, propose_reshare: 1, vote_reshare: 1, post_reshare_dealing: 2, confirm_reshare: 3 };
  for (const [fn, n] of Object.entries(least)) assert.ok((calls.get(fn) ?? 0) >= n, `${fn}: ${calls.get(fn) ?? 0} recorded, ${n} expected`);
  assert.ok(own.filter((t) => t.expected === "failed").length >= 2);
  // Every transaction of the instance that docs/EVIDENCE.md cites (sections 18, 19, 21 and 22) is recorded.
  const recorded = new Set(txs.map((t) => t.hash));
  const evidence = readFileSync(join(REPO_ROOT, "docs", "EVIDENCE.md"), "utf8").split(/^## /m).filter((s) => /^(18|19|21|22)\. /.test(s));
  assert.equal(evidence.length, 4);
  const cited = evidence.flatMap((s) => [...s.matchAll(/testnet\/tx\/([0-9a-f]{64})/g)].map((m) => m[1]!));
  assert.ok(cited.length >= 39);
  assert.deepEqual(cited.filter((h) => !recorded.has(h)), []);
  assert.equal(recordedTransactions({ ...info, contract: OTHER }, null, log).length, 2, "another instance's record is not this one's");
});

// ---------------------------------------------------------------- npm run verify

/** A one-transaction instance: the in-memory contract, whose only recorded transaction is `tx`. */
async function verifyWith(argv: string[], fetch: HistoryFetch, tx: Transaction, used: boolean, log: InstanceLog["transactions"] = []): Promise<{ code: number; text: string }> {
  const sc = await scenario();
  const root = mkdtempSync(join(tmpdir(), "warrant-history-"));
  made.push(root);
  for (const f of ["deployments/warrant-wasm.json", "deployments/confidential-token.json", "wasm/SHA256SUMS", ...["register", "withdraw", "transfer", "spender_transfer", "set_spender"].map((c) => `vendor/confidential-sdk/circuits/vks/${c}.vk.bin`)]) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    copyFileSync(join(REPO_ROOT, f), join(root, f));
  }
  if (log.length > 0) {
    const path = instanceLogPath(root, sc.info.contract);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(sealInstanceLog({ version: 1, kind: "warrant-instance-transactions", network: "testnet", networkPassphrase: TESTNET.passphrase, contract: sc.info.contract, fromLedger: 1, toLedger: LEDGER, updatedAt: "", previousSha256: null, transactions: log })));
  }
  const topic = [xdr.ScVal.scvSymbol("register").toXDR("base64")];
  const file = { token: sc.info.token, events: [{ id: "1-0", ledger: LEDGER, txHash: hashOf(tx), topic, value: "" }], envelopes: {} } as unknown as ArchiveFile;
  const reader = Object.assign(Object.create(sc.reader) as InstanceReader, { eventArchive: () => ({ file, used }) });
  const { deployTx: _d, grantTx: _g, ...info } = sc.info as InstanceInfo;
  const out: string[] = [];
  const d: VerifyDeps = { out: (l) => out.push(l), root, env: {}, reader: () => ({ reader, info }), sleep: async () => undefined, historyFetch: fetch, registry: quorumOnly };
  const code = await runVerify(parseVerifyArgs(["--contract", sc.info.contract, "--setup", ...argv]), d);
  return { code, text: out.join("\n") };
}

test("verify --history adds the archives' answer to the facts and to the exit code: 0, 1 on a contradiction, 3 when not checked", async () => {
  const token = (await scenario()).info.token;
  const tx = call(token);
  const good = checkpoint({ [LEDGER]: [{ tx }] });
  const ok = await verifyWith(["--history"], serve(same(good)), tx, false);
  assert.match(ok.text, new RegExp(`ok +transaction ${hashOf(tx)}`));
  assert.match(ok.text, /info .*contract events and contract error codes/);
  assert.equal(ok.code, 0, ok.text);
  const bad = await verifyWith(["--history"], serve(same(checkpoint({ [LEDGER]: [{ tx, failed: true }] }))), tx, false);
  assert.equal(bad.code, 1, bad.text);
  const down = await verifyWith(["--history"], serve(same("down")), tx, false);
  assert.match(down.text, /SKIP transaction/);
  assert.equal(down.code, 3, down.text);
});

test("verify --history checks the instance's own recorded transactions too, a failure as a failure", async () => {
  const { contract, token } = (await scenario()).info;
  const [event, open, refused] = [call(token), call(contract, "open_warrant"), call(contract, "publish_delivery")];
  const files = serve(same(checkpoint({ [LEDGER]: [{ tx: event }, { tx: open }, { tx: refused, failed: true }] })));
  const at = (tx: Transaction, fn: string, outcome: "success" | "failed", events: string[]) => ({ hash: hashOf(tx), ledger: LEDGER, outcome, contract, fn, events });
  const good = await verifyWith(["--history"], files, event, false, [at(open, "open_warrant", "success", ["warrant_opened"]), at(refused, "publish_delivery", "failed", [])]);
  assert.equal(good.code, 0, good.text);
  assert.match(good.text, new RegExp(`ok +transaction ${hashOf(open)} \\(warrant_opened\\) succeeded`));
  assert.match(good.text, new RegExp(`ok +transaction ${hashOf(refused)} \\(recorded as failed\\) failed as recorded`));
  // A record that hides the failure, or names another call, is contradicted.
  for (const wrong of [at(refused, "publish_delivery", "success", ["delivery_published"]), at(open, "approve", "success", ["warrant_vote"])]) {
    assert.equal((await verifyWith(["--history"], files, event, false, [wrong])).code, 1);
  }
});

test("verify asks the history archives by itself only when it had to use the repository's event archive", async () => {
  const tx = call((await scenario()).info.token);
  const asked: string[] = [];
  const f = serve(same(checkpoint({ [LEDGER]: [{ tx }] })), asked);
  assert.equal((await verifyWith([], f, tx, false)).code, 0);
  assert.deepEqual(asked, []);
  const auto = await verifyWith([], f, tx, true);
  assert.match(auto.text, /the RPC no longer has/);
  assert.match(auto.text, new RegExp(`ok +transaction ${hashOf(tx)}`));
  assert.equal(auto.code, 0, auto.text);
});

test("verify --history is refused with --snapshot (no network) and with --watch (no verdict)", () => {
  assert.equal(parseVerifyArgs(["--reference", "--history"]).history, true);
  assert.throws(() => parseVerifyArgs(["--snapshot", "s.json", "--history"]), /--history/);
  assert.throws(() => parseVerifyArgs(["--watch", "--history"]), /--history/);
});

test("the live reader says when a transfer came from the event archive", async () => {
  const { archive, info } = reference();
  const { LiveReader } = await import("../src/live.js");
  const { ArchiveTransferLookup } = await import("../../guardian/src/archive.js");
  const lookup = new ArchiveTransferLookup(archive);
  const reader = new LiveReader(info, lookup, { server: { getTransaction: async () => ({ status: "NOT_FOUND" }) } as never });
  assert.equal(reader.eventArchive()!.used, false);
  // The lookup of the instance's token, answering from the archive as it does once the RPC and Horizon have been asked.
  (reader as unknown as { lookups: Map<string, unknown> }).lookups.set(info.token, lookup);
  const hash = Object.keys(archive.envelopes)[0]!;
  const event = (await lookup.transfersOf(Buffer.from(hash, "hex")))[0]!.event;
  assert.ok(await reader.transfer(event));
  assert.equal(reader.eventArchive()!.used, true);
  assert.equal(new LiveReader(info).eventArchive(), null);
});

test("live: the SDF's archives confirm every recorded transaction of the reference instance", { skip: process.env.WARRANT_LIVE_HISTORY !== "1" && "set WARRANT_LIVE_HISTORY=1 (about 52 MB from history.stellar.org)" }, async () => {
  const { info, archive, log } = reference();
  const txs = recordedTransactions(info, archive, log);
  const report = await checkHistory(txs);
  assert.deepEqual(report.results.map((r) => [r.status, r.why]), txs.map(() => ["confirmed", ""]));
});

test("history: an archive's file that is cut short or is not a stream of records is not read as an empty one", () => {
  const mark = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  assert.deepEqual(streamOf(gzipSync(Buffer.concat([mark(0x80000004), Buffer.from("abcd")]))).map(String), ["abcd"]);
  for (const raw of [Buffer.concat([mark(0x80000008), Buffer.from("abcd")]), Buffer.concat([mark(4), Buffer.from("abcd")]), Buffer.concat([mark(0x80000000), mark(0)]), Buffer.from("ab")]) {
    assert.throws(() => streamOf(gzipSync(raw)), /not a stream of XDR records/);
  }
});

test("history: why an archive did not answer is said: no such file, or a server error", async () => {
  const { token } = (await scenario()).info;
  const tx = { hash: hashOf(call(token)), ledger: LEDGER, label: "x" };
  const why = async (status: number) => (await checkHistory([tx], { fetch: async () => new Response("no", { status }) })).results[0]!;
  assert.equal((await why(404)).status, "unchecked");
  assert.match(JSON.stringify(await why(404)), /not published yet, or the testnet was reset/);
  assert.match(JSON.stringify(await why(503)), /HTTP 503/);
});

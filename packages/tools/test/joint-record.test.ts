/**
 * The recorded run with joint accounts (src/joint-record.ts, npm run verify
 * -- --joint): the committed record passes from the file alone, every kind of
 * damage fails, and the ledger's configuration is what decides online. No
 * network: the ledger is a fake one.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Keypair, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { TESTNET, describeCall, type AccountSigners } from "@warrant/chain";
import { fromHex } from "@warrant/core";

import { REPO_ROOT } from "../src/infra.js";
import { keepSeparate, jointLiveChecks, jointRecordChecks, jointRecordPath, jointTransactions, publishHandOffs, readJointRecord, separateWasm, type JointReader, type JointRecord } from "../src/joint-record.js";
import { quorumOnly } from "./helpers.js";
import { INCOMPLETE, parseVerifyArgs, runVerify, type VerifyDeps } from "../src/verify.js";

const recorded = (): JointRecord => readJointRecord(jointRecordPath());
const failures = (r: JointRecord) => jointRecordChecks(r).filter((l) => l.verdict !== "ok").map((l) => l.text);
const openOf = (r: JointRecord) => r.transactions.find((t) => t.hash === r.warrant.openTx)!;

/** The wasm hash each recorded contract runs: the two parts may be of different builds. */
const builds = (r: JointRecord) => async (contract: string) => (contract === r.contract ? r.wasmSha256 : r.separate!.wasmSha256!);

/** The ledger as the record says it is, with changes. */
function ledger(r: JointRecord, o: { signers?: (a: AccountSigners) => AccountSigners; envelope?: (hash: string) => string | null; approvals?: number[]; published?: number[]; noticeAt?: number } = {}): JointReader {
  const args = (envelope: string) => describeCall(TransactionBuilder.fromXDR(envelope, TESTNET.passphrase) as Transaction).args;
  const s = r.separate!;
  const all = [...r.transactions, ...s.transactions];
  return {
    signers: async (account) => {
      const a = structuredClone([r.authority, r.organisation, s.authority].find((x) => x.account === account)!);
      return o.signers ? o.signers(a) : a;
    },
    warrant: async (contract) =>
      contract === r.contract
        ? { authority: r.authority.account, scopeHash: fromHex(args(openOf(r).envelope!)[1]!), approvals: o.approvals ?? r.warrant.approvals, delivered: r.warrant.delivered, published: r.warrant.delivered, revealedAt: 1, noticeAt: 1 }
        : { authority: s.authority.account, scopeHash: fromHex(args(s.transactions[1]!.envelope!)[1]!), approvals: [1, 2], delivered: [1, 2], published: o.published ?? [1, 2], revealedAt: 1, noticeAt: o.noticeAt ?? s.warrant.newNoticeAt },
    envelope: async (hash) => (o.envelope ? o.envelope(hash) : all.find((t) => t.hash === hash)!.envelope!),
  };
}

test("joint record: the committed run passes every check from the file alone, and holds no secret", () => {
  const r = recorded();
  assert.deepEqual(failures(r), []);
  assert.deepEqual(r.refused.map((x) => [x.account, x.method, x.code]), [["authority", "open_warrant", "txBadAuth"], ["organisation", "approve", "txBadAuth"]]);
  assert.doesNotMatch(JSON.stringify(r), /"S[A-Z2-7]{55}"/);
});

test("joint record: an account where one key is enough, or the master key is, fails", () => {
  const heavy = recorded();
  heavy.authority.signers[0]!.weight = 2;
  assert.match(failures(heavy).join("\n"), /court alone reaches/);
  const master = recorded();
  master.organisation.masterWeight = 2;
  assert.match(failures(master).join("\n"), /own key alone reaches/);
});

test("joint record: an envelope with one signature, or of another transaction, fails", () => {
  const one = recorded();
  const tx = TransactionBuilder.fromXDR(openOf(one).envelope!, TESTNET.passphrase) as Transaction;
  tx.signatures.pop();
  openOf(one).envelope = tx.toXDR();
  assert.match(failures(one).join("\n"), /open_warrant.*carries 1 valid signature/);

  const other = recorded();
  openOf(other).envelope = other.transactions.find((t) => t.hash === other.warrant.organisationApproveTx)!.envelope!;
  assert.match(failures(other).join("\n"), /open_warrant.*is NOT that transaction/);

  const forged = recorded();
  const f = TransactionBuilder.fromXDR(openOf(forged).envelope!, TESTNET.passphrase) as Transaction;
  f.signatures.pop();
  f.sign(Keypair.random());
  openOf(forged).envelope = f.toXDR();
  assert.match(failures(forged).join("\n"), /open_warrant.*carries 1 valid signature/);
});

test("joint record: a refused attempt that carried two signatures, or another answer, or none recorded, fails", () => {
  const two = recorded();
  two.refused[0]!.envelope = openOf(two).envelope!;
  assert.match(failures(two).join("\n"), /requester alone: signed by NOT that one key only/);
  const answer = recorded();
  answer.refused[1]!.errorResultXdr = "AAAAAAAAAGT////2AAAAAA=="; // txBadAuthExtra
  assert.match(failures(answer).join("\n"), /officer alone.*txBadAuthExtra/);
  const none = recorded();
  none.refused = [none.refused[0]!];
  assert.match(failures(none).join("\n"), /no refused attempt on the organisation/);
});

test("joint record: an opened amount that is not the wallet's fails", () => {
  const r = recorded();
  r.warrant.openedAmount = "1";
  assert.equal(failures(r).length, 1);
});

test("joint record, live: the ledger's own signers decide, also when the record says otherwise", async () => {
  const r = recorded();
  assert.deepEqual((await jointLiveChecks(r, ledger(r))).lines.filter((l) => l.verdict !== "ok"), []);
  const { lines: loosened } = await jointLiveChecks(r, ledger(r, { signers: (a) => ({ ...a, thresholds: { low: 1, medium: 1, high: 1 } }) }));
  const bad = loosened.filter((l) => l.verdict === "fail").map((l) => l.text).join("\n");
  assert.match(bad, /authority account .*alone reaches/);
  assert.match(bad, /organisation account: the ledger's signers and thresholds are NOT the recorded ones/);
  const { lines: absent } = await jointLiveChecks(r, ledger(r, { approvals: [1] }));
  assert.equal(absent.filter((l) => l.verdict === "fail").length, 1);
});

test("joint record, live: a transaction the RPC forgot is said so and does not fail; another envelope does", async () => {
  const r = recorded();
  const { lines: gone, gone: hashes } = await jointLiveChecks(r, ledger(r, { envelope: () => null }));
  assert.equal(gone.filter((l) => l.verdict === "fail").length, 0);
  assert.equal(gone.filter((l) => l.verdict === "info" && /no longer has it/.test(l.text)).length, 2 + r.separate!.transactions.length);
  assert.deepEqual(hashes, [r.warrant.openTx, r.warrant.organisationApproveTx, ...r.separate!.transactions.map((t) => t.hash)]);
  const { lines: swapped } = await jointLiveChecks(r, ledger(r, { envelope: () => "AAAA" }));
  assert.equal(swapped.filter((l) => l.verdict === "fail").length, 2 + r.separate!.transactions.length);
});

test("verify --joint: offline reads no network, online adds the ledger, and it takes no other option", async () => {
  const out: string[] = [];
  const r = recorded();
  let reads = 0;
  const reader = ledger(r);
  const deps: VerifyDeps = {
    out: (l) => out.push(l),
    root: REPO_ROOT,
    env: {},
    reader: () => {
      throw new Error("no instance is read");
    },
    sleep: async () => undefined,
    code: builds(r),
    registry: quorumOnly,
    joint: { ...reader, signers: (a) => ((reads += 1), reader.signers(a)) },
  };
  assert.equal(await runVerify(parseVerifyArgs(["--joint", "--offline"]), deps), 0);
  assert.equal(reads, 0);
  assert.equal(await runVerify(parseVerifyArgs(["--joint"]), deps), 0);
  assert.equal(reads, 3);
  assert.match(out.join("\n"), /facts checked: \d+ ok/);
  assert.throws(() => parseVerifyArgs(["--offline"]), /--offline goes with --joint/);
  assert.throws(() => parseVerifyArgs(["--joint", "--reference"]), /give it alone/);
});

test("joint record: every transaction is listed for the history archives, with its call where the record has the envelope", () => {
  const r = recorded();
  const all = jointTransactions(r);
  assert.equal(all.length, r.transactions.length + r.separate!.transactions.length);
  assert.ok(all.every((t) => t.expected === undefined || t.expected === "success"));
  const by = (hash: string) => all.find((t) => t.hash === hash)!;
  assert.deepEqual([by(r.warrant.openTx).contract, by(r.warrant.openTx).fn], [r.contract, "open_warrant"]);
  assert.equal(by(r.warrant.organisationApproveTx).fn, "approve");
  assert.deepEqual(all.filter((t) => t.fn === "create contract").map((t) => [t.contract, t.ledger]), [[r.contract, r.deployedLedger]]);
  assert.deepEqual(all.slice(r.transactions.length).map((t) => [t.contract, t.fn]), r.separate!.transactions.map((t) => [r.separate!.contract, t.method]));
  assert.ok(!all.some((t) => r.refused.some((x) => x.hash === t.hash)), "a refused attempt is in no ledger");
});

test("verify --joint --history asks the archives, and without --history only for what the RPC forgot", async () => {
  const r = recorded();
  const run = async (argv: string[], envelope?: () => null) => {
    const out: string[] = [];
    let asked = 0;
    const historyFetch = async () => {
      asked += 1;
      throw new Error("no network in a test");
    };
    const code = await runVerify(parseVerifyArgs(["--joint", ...argv]), { out: (l: string) => out.push(l), root: REPO_ROOT, joint: ledger(r, envelope ? { envelope } : {}), historyFetch, registry: quorumOnly, code: builds(r) } as unknown as VerifyDeps);
    return { code, asked, text: out.join("\n") };
  };
  const plain = await run([]);
  assert.deepEqual([plain.code, plain.asked], [0, 0]);
  const asked = await run(["--history"]);
  assert.ok(asked.asked > 0);
  assert.equal(asked.code, INCOMPLETE);
  assert.match(asked.text, new RegExp(`${jointTransactions(r).length} NOT checked`));
  const gone = await run([], () => null);
  assert.equal(gone.code, INCOMPLETE);
  assert.match(gone.text, new RegExp(`[^0-9]${2 + r.separate!.transactions.length} NOT checked`));
  assert.throws(() => parseVerifyArgs(["--joint", "--offline", "--history"]), /--history reads the network/);
});

test("separate processes: every hand-off of register, open, extend and publish is checked, and a missing one, a lone signature or another amount fails", () => {
  const r = recorded();
  const lines = jointRecordChecks(r).filter((l) => l.text.startsWith("separate processes"));
  assert.equal(lines.filter((l) => /carries 2 valid signature\(s\)/.test(l.text)).length, r.separate!.transactions.length);
  assert.match(r.note, /CLI check/, "the stray authority on the first instance is stated");

  const missing = recorded();
  missing.separate!.transactions.splice(2, 1);
  assert.match(failures(missing).join("\n"), /holds the hand-offs/);
  for (let i = 0; i < r.separate!.transactions.length; i += 1) {
    const one = recorded();
    const t = one.separate!.transactions[i]!;
    const tx = TransactionBuilder.fromXDR(t.envelope!, TESTNET.passphrase) as Transaction;
    tx.signatures.pop();
    t.envelope = tx.toXDR();
    assert.match(failures(one).join("\n"), new RegExp(`separate processes: ${t.method}.*carries 1 valid`));
  }
  const amount = recorded();
  amount.separate!.warrant.openedAmount = "1";
  assert.equal(failures(amount).length, 1);
});

test("recording the first run again keeps the separate run of the committed record, with the build it ran on", () => {
  const committed = recorded();
  const { separate: _dropped, ...again } = recorded();
  assert.deepEqual(keepSeparate(committed)(again).separate, committed.separate);
  assert.equal(keepSeparate(null)(again).separate, undefined, "no committed record: nothing to keep");
  assert.equal(keepSeparate(again)(again).separate, undefined);
  const other = keepSeparate(committed)({ ...again, wasmSha256: "ab".repeat(32) });
  assert.deepEqual(other.separate, { ...committed.separate, wasmSha256: separateWasm(committed) });
  assert.equal(separateWasm(other), separateWasm(committed), "a run on another build does not change what the kept part ran on");
});

test("separate processes: a checked warrant hands off one file at publication, an ordinary one a file per delivery too", () => {
  assert.equal(publishHandOffs(true, 2), 1);
  assert.equal(publishHandOffs(false, 2), 3);
  const holds = (methods: string[]) => {
    const r = recorded();
    const t = r.separate!.transactions[0]!;
    r.separate!.transactions = methods.map((method, i) => ({ ...t, method, hash: String(i) }));
    r.separate!.warrant.openTx = "1";
    r.separate!.warrant.extensionTx = "2";
    return jointRecordChecks(r).find((l) => /holds the hand-offs/.test(l.text))!.verdict;
  };
  const first = ["propose_authority", "open_checked_warrant", "request_extension", "reveal_scope"];
  assert.equal(holds(first), "ok");
  assert.equal(holds([...first, "publish_delivery"]), "fail");
  const ordinary = first.map((m) => (m === "open_checked_warrant" ? "open_warrant" : m));
  assert.equal(holds(ordinary), "fail", "an ordinary warrant with its deliveries not published");
  assert.equal(holds([...ordinary, "publish_delivery", "publish_delivery"]), "ok");
});

test("separate processes, live: a notice date nobody moved, or a trail not published, fails", async () => {
  const r = recorded();
  for (const o of [{ noticeAt: 5 }, { published: [1] }]) {
    const bad = (await jointLiveChecks(r, ledger(r, o))).lines.filter((l) => l.verdict === "fail").map((l) => l.text);
    assert.equal(bad.length, 1);
    assert.match(bad[0]!, /NOT/);
  }
});

/** Every claim of the record changed alone: the line that states it fails, and only by that claim. */
test("joint record: each claim of a co-signed transaction, changed alone, fails its line", () => {
  const extra = (envelope: string, change: (tx: Transaction) => void) => {
    const tx = TransactionBuilder.fromXDR(envelope, TESTNET.passphrase) as Transaction;
    change(tx);
    return tx.toXDR();
  };
  const other = "ab".repeat(32);
  const cases: [string, (r: JointRecord) => void, RegExp][] = [
    ["hash", (r) => (openOf(r).hash = r.warrant.openTx = other), /open_warrant of warrant.*is NOT that transaction/],
    ["contract", (r) => (r.contract = r.separate!.contract), /open_warrant of warrant.*is NOT that transaction/],
    ["method", (r) => (r.separate!.transactions[0]!.method = "approve"), /separate processes: approve.*is NOT that transaction/],
    ["a stranger's signature besides the two", (r) => (openOf(r).envelope = extra(openOf(r).envelope!, (tx) => tx.sign(Keypair.random()))), /open_warrant of warrant.*carries 2 valid/],
    ["one signature that is enough by weight", (r) => {
      r.authority.thresholds.medium = 1;
      openOf(r).envelope = extra(openOf(r).envelope!, (tx) => void tx.signatures.pop());
    }, /open_warrant of warrant.*carries 1 valid/],
    ["two signatures that are not enough by weight", (r) => (r.authority.thresholds.medium = 3), /open_warrant of warrant.*carries 2 valid/],
    ["no envelope", (r) => delete openOf(r).envelope, /open_warrant.*no envelope/],
    ["keys that together never reach the threshold", (r) => (r.authority.thresholds = { low: 9, medium: 9, high: 9 }), /authority account .*no signer alone reaches/],
    ["the master key's weight", (r) => (r.organisation.masterWeight = 2), /organisation account.*its master key weighs 2/],
    ["the opened balance", (r) => (r.warrant.openedSenderBalance = "1"), /recorded opening by guardians/],
    ["the order of the hand-offs", (r) => void r.separate!.transactions.reverse(), /holds the hand-offs/],
    ["the account", (r) => (r.authority.account = r.organisation.account), /open_warrant of warrant.*is NOT that transaction/],
    ["the method of a hand-off", (r) => (r.separate!.transactions[0]!.method = "approve"), /holds the hand-offs/],
    ["another open_warrant", (r) => (r.separate!.warrant.openTx = other), /holds the hand-offs/],
    ["another request_extension", (r) => (r.separate!.warrant.extensionTx = other), /holds the hand-offs/],
  ];
  for (const [name, change, why] of cases) {
    const r = recorded();
    change(r);
    assert.match(failures(r).join("\n"), why, name);
  }
});

test("joint record: each claim of a refused attempt, changed alone, fails its line", () => {
  const EXTRA = "AAAAAAAAAGT////2AAAAAA=="; // txBadAuthExtra
  const cases: [string, (x: JointRecord["refused"][number], r: JointRecord) => void][] = [
    ["hash", (x) => (x.hash = "ab".repeat(32))],
    ["contract", (_x, r) => (r.contract = r.separate!.contract)],
    ["method", (x) => (x.method = "approve")],
    ["account", (x, r) => (r[x.account].account = r.separate!.authority.account)],
    ["the key that signed", (x, r) => (x.signedBy = r.organisation.signers[0]!.key)],
    ["a stranger's signature", (x) => {
      const tx = TransactionBuilder.fromXDR(x.envelope, TESTNET.passphrase) as Transaction;
      tx.sign(Keypair.random());
      x.envelope = tx.toXDR();
    }],
    ["a key that was enough", (_x, r) => (r.authority.thresholds.medium = 1)],
    ["status", (x) => (x.status = "PENDING")],
    ["code", (x) => (x.code = "txBadSeq")],
    ["another refusal", (x) => Object.assign(x, { errorResultXdr: EXTRA, code: "txBadAuthExtra" })],
    ["a sequence number used", (x) => (x.sequenceAfter = String(BigInt(x.sequenceAfter) + 1n))],
  ];
  for (const [name, change] of cases) {
    const r = recorded();
    const x = r.refused[0]!;
    change(x, r);
    assert.ok(failures(r).some((l) => l.startsWith(`${x.what}: `)), name);
  }
});

test("joint record, live: each thing the contract says otherwise fails its line", async () => {
  type W = NonNullable<Awaited<ReturnType<JointReader["warrant"]>>>;
  const run = async (which: "first" | "separate", change: (w: W, r: JointRecord) => W | null) => {
    const r = recorded();
    const base = ledger(r);
    const reader: JointReader = { ...base, warrant: async (c, id) => { const w = (await base.warrant(c, id))!; return (c === r.contract) === (which === "first") ? change(w, r) : w; } };
    return (await jointLiveChecks(r, reader)).lines.filter((l) => l.verdict === "fail").map((l) => l.text);
  };
  const zero = new Uint8Array(32);
  for (const [which, change, why] of [
    ["first", () => null, /is not on the contract/],
    ["first", (w, r) => ({ ...w, authority: r.organisation.account }), /opened by the joint authority/],
    ["first", (w) => ({ ...w, scopeHash: zero }), /opened by the joint authority/],
    ["first", (w) => ({ ...w, delivered: [1] }), /delivered by \[1\]/],
    ["separate", () => null, /was opened by that account/],
    ["separate", (w, r) => ({ ...w, authority: r.organisation.account }), /was opened by that account/],
    ["separate", (w) => ({ ...w, scopeHash: zero }), /was opened by that account/],
    ["separate", (w) => ({ ...w, revealedAt: null }), /its trail is NOT/],
    ["separate", (w) => ({ ...w, delivered: [1], published: [1] }), /its trail is NOT/],
    ["separate", (w, r) => ((r.separate!.warrant.newNoticeAt += 1), w), /its notice date is NOT/],
    ["separate", (w, r) => ((r.separate!.warrant.newNoticeAt += 1), { ...w, noticeAt: r.separate!.warrant.newNoticeAt }), /its notice date is NOT/],
  ] as ["first" | "separate", (w: W, r: JointRecord) => W | null, RegExp][]) {
    assert.match((await run(which, change)).join("\n"), why);
  }
});

test("joint record: a file that is not a recorded run of this version for the testnet is refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "warrant-joint-record-"));
  try {
    for (const over of [{ kind: "x" }, { version: 2 }, { network: "public" }]) {
      const path = join(dir, "r.json");
      writeFileSync(path, JSON.stringify({ ...recorded(), ...over }));
      assert.throws(() => readJointRecord(path), /not a recorded run/, JSON.stringify(over));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

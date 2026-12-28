/**
 * The record of npm run attacks (contracts/warrant/evidence/testnet-attacks.json):
 * it checks against itself without a network, a changed record does not, and
 * npm run verify -- --attacks never passes a transaction the RPC no longer has.
 */

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Account, Asset, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { TESTNET, warrantPins, type RawRpc } from "@warrant/chain";

import { parseAttacksArgs } from "../../guardian/test/e2e/attacks.js";
import { ALL_ATTACKS, CHECKED_REFUSALS } from "../src/attacks/checked-plan.js";
import { ATTACKS, errorCode } from "../src/attacks/plan.js";
import { ATTACKS_RECORD, DEPLOY, attackTransactions, chainChecks, decodeCall, loadAttackRecord, recordChecks, type AttackRecord } from "../src/attacks/record.js";
import { liveCodeLines, recordedCodeLine } from "../src/facts.js";
import { REPO_ROOT } from "../src/infra.js";
import { jointRecordPath, readJointRecord } from "../src/joint-record.js";
import { quorumOnly } from "./helpers.js";
import { INCOMPLETE, parseVerifyArgs, runVerify, type VerifyDeps } from "../src/verify.js";

const record = loadAttackRecord();
const failures = (r: AttackRecord) => recordChecks(r).filter((l) => l.verdict === "fail").map((l) => l.text);
/** The failures of a copy of the record after `change`. */
const after = (change: (r: AttackRecord) => void) => {
  const r = structuredClone(record);
  change(r);
  return failures(r).join("\n");
};

/** An RPC that still has every recorded transaction, unless `change` says otherwise. */
const rpcOf = (change: (hash: string, answer: Record<string, unknown>) => Record<string, unknown> = (_h, a) => a): RawRpc => {
  const all = [...record.attacks.map((t) => ({ t, status: "FAILED", ev: t.onChain.diagnosticEvents })), ...record.honest.map((t) => ({ t, status: "SUCCESS", ev: [] as string[] }))];
  return async (method, params) => {
    assert.equal(method, "getTransaction");
    const x = all.find((y) => y.t.hash === params!.hash);
    if (!x) return { status: "NOT_FOUND", oldestLedger: 99_999_999 };
    return change(x.t.hash, { status: x.status, ledger: x.t.ledger, oldestLedger: 1, envelopeXdr: x.t.envelope, diagnosticEventsXdr: x.ev });
  };
};

test("attacks: 27 distinct attacks, each expecting an error the contract has", () => {
  assert.deepEqual([ATTACKS.length, ALL_ATTACKS.length], [18, 27]);
  assert.equal(new Set(ALL_ATTACKS.map((a) => a.id)).size, ALL_ATTACKS.length);
  for (const a of ALL_ATTACKS) assert.ok(errorCode(a.error) > 0, a.id);
  assert.equal(errorCode("NotGuardian"), 1);
  assert.throws(() => errorCode("NoSuchError"), /no error NoSuchError/);
});

test("attacks: each committed record, on the build new instances get and on the earlier one, agrees with itself, every code read from the chain", () => {
  const earlier = loadAttackRecord(join(REPO_ROOT, "contracts/warrant/evidence/testnet-attacks-dec20.json"));
  for (const [r, plan, pin] of [[record, ALL_ATTACKS, "warrant-dec27"], [earlier, ATTACKS, "warrant-dec20"]] as const) {
    assert.deepEqual(failures(r), []);
    const lines = recordChecks(r);
    assert.equal(r.attacks.length, plan.length);
    for (const a of plan) assert.ok(lines.some((l) => l.verdict === "ok" && l.text.startsWith(`${a.id}: `)), a.id);
    assert.ok(r.attacks.every((a) => a.onChain.code === a.expected.code));
    assert.ok(r.honest.length > 0);
    assert.equal(r.wasmSha256, warrantPins(REPO_ROOT).find((p) => p.name === pin)!.sha256);
  }
  // A record that drops its plan is held to the 18 and does not pass.
  assert.notDeepEqual(failures({ ...record, plan: undefined } as unknown as AttackRecord), []);
});

test("checked deliveries: the committed run's refusals are those of its plan, every code read from the chain", () => {
  const run = loadAttackRecord(join(REPO_ROOT, "contracts/warrant/evidence/testnet-checked-dec27.json"));
  assert.equal(run.plan, "checked");
  assert.deepEqual(failures(run), []);
  assert.deepEqual(run.attacks.map((a) => a.id).sort(), CHECKED_REFUSALS.map((a) => a.id).sort());
  for (const a of run.attacks) assert.deepEqual([a.function, a.expected.code, a.onChain.code], [CHECKED_REFUSALS.find((x) => x.id === a.id)!.fn, errorCode(a.expected.name), a.expected.code], a.id);
  // Sixteen parts were accepted: eight per guardian, whatever the warrant names.
  assert.equal(run.honest.filter((h) => h.function === "deliver_item").length, 16);
  // The record of npm run attacks is not judged by this plan, nor the other way round.
  assert.notDeepEqual(failures({ ...run, plan: undefined } as unknown as AttackRecord), []);
});

test("attacks: an envelope gives its hash, its signer, its contract and its function, a deployment the contract it makes", () => {
  const a = record.attacks[0]!;
  assert.deepEqual(decodeCall(a.envelope), { hash: a.hash, source: a.attacker.address, signed: true, contract: record.contract, function: a.function, wasm: null });
  const d = record.honest.find((h) => h.function === DEPLOY && h.contract === record.contract)!;
  assert.equal(decodeCall(d.envelope).wasm, record.wasmSha256);
});

test("attacks: a record changed by hand is refused, and the line says what does not agree", () => {
  assert.match(after((r) => (r.attacks[0]!.hash = "ab".repeat(32))), /ceremony-repeat: its envelope hashes to/);
  assert.match(after((r) => (r.attacks[0]!.envelope = r.attacks[1]!.envelope)), /ceremony-repeat: its envelope hashes to .*its source is/);
  assert.match(after((r) => (r.attacks[0]!.envelope = "AAAA")), /does not decode/);
  assert.match(after((r) => (r.attacks[2]!.function = "reject")), /outsider-votes: its description/);
  assert.match(after((r) => (r.attacks[2]!.what = "Something else.")), /outsider-votes: its description/);
  assert.match(after((r) => (r.attacks[2]!.expected = { name: "Suspended", code: 22 })), /it expects Suspended \(22\), not NotGuardian \(1\)/);
  assert.match(after((r) => (r.attacks[2]!.onChain.code = 9)), /its diagnostic events say Error\(Contract, #1\)/);
  assert.match(after((r) => (r.attacks[2]!.onChain = r.attacks[3]!.onChain)), /the chain answered Error\(Contract, #8\), not NotGuardian \(1\)/);
  assert.match(after((r) => (r.attacks[2]!.simulation.code = 9)), /its simulation says/);
  assert.match(after((r) => Object.assign(r.attacks[2]!, { resultXdr: r.honest[0]!.resultXdr, result: r.honest[0]!.result })), /outsider-votes: its result is txSuccess/);
  assert.match(after((r) => void r.attacks.pop()), /missing or repeated: deal-other-key/);
  assert.match(after((r) => (r.contract = record.registry)), /it calls contract/);
  assert.match(after((r) => (r.wasmSha256 = "00".repeat(32))), /does not create contract/);
  assert.match(after((r) => (r.honest = [])), /no honest step/);
  assert.match(after((r) => (r.honest[5]!.hash = "cd".repeat(32))), /honest step .* its envelope hashes to/);
});

test("attacks: a code the chain did not give is said to come from the simulation only", () => {
  const r = structuredClone(record);
  r.attacks[2]!.onChain = { error: null, code: null, diagnosticEvents: [] };
  const line = recordChecks(r).find((l) => l.text.startsWith("outsider-votes"))!;
  assert.equal(line.verdict, "ok");
  assert.match(line.text, /code from simulation only/);
});

test("attacks: one function lists every transaction with its ledger and what it must say", () => {
  const all = attackTransactions(record);
  assert.equal(all.filter((t) => t.expected === "failed").length, ALL_ATTACKS.length);
  assert.equal(all.filter((t) => t.expected === "success").length, record.honest.length);
  assert.ok(all.every((t) => /^[0-9a-f]{64}$/.test(t.hash) && t.ledger > 0 && t.contract && t.fn));
  const deploy = all.find((t) => t.hash === record.honest.find((h) => h.function === DEPLOY && h.contract === record.contract)!.hash)!;
  assert.equal(deploy.fn, "create contract", "a deployment is named as the history check names it");
});

test("attacks on the testnet: a transaction the RPC has is checked; a success, another code or a missing one fails", async () => {
  const { lines, gone } = await chainChecks(record, rpcOf());
  assert.deepEqual(gone, []);
  assert.ok(lines.every((l) => l.verdict === "ok"), JSON.stringify(lines.filter((l) => l.verdict !== "ok")));
  assert.match(lines[2]!.text, /FAILED on testnet in ledger \d+, with NotGuardian \(1\)/);
  const target = record.attacks[2]!.hash;
  const line = async (patch: Record<string, unknown>) => (await chainChecks(record, rpcOf((h, a) => (h === target ? { ...a, ...patch } : a)))).lines[2]!;
  assert.deepEqual((await line({ status: "SUCCESS" })).verdict, "fail");
  assert.match((await line({ diagnosticEventsXdr: record.attacks[3]!.onChain.diagnosticEvents })).text, /the chain answered Error\(Contract, #8\)/);
  assert.equal((await line({ envelopeXdr: "AAAA" })).verdict, "fail");
  assert.equal((await line({ status: "NOT_FOUND" })).verdict, "fail", "the RPC keeps that ledger, so the transaction must be there");
  const bare = await line({ diagnosticEventsXdr: undefined });
  assert.equal(bare.verdict, "ok");
  assert.match(bare.text, /gave no error code/);
});

test("attacks on the testnet: once the RPC forgot the ledgers nothing passes on its word, and verify --attacks asks the history archives by itself", async () => {
  const gone = rpcOf(() => ({ status: "NOT_FOUND", oldestLedger: 99_999_999 }));
  const forgotten = await chainChecks(record, gone);
  assert.ok(forgotten.lines.every((l) => l.verdict === "info" && /the RPC no longer keeps/.test(l.text)));
  assert.equal(forgotten.gone.length, record.attacks.length + record.honest.length);
  const run = async (raw: RawRpc, path = ATTACKS_RECORD, history = false) => {
    const out: string[] = [];
    let asked = 0;
    const historyFetch = async () => {
      asked += 1;
      throw new Error("no network in a test");
    };
    const code = await runVerify(parseVerifyArgs(["--attacks", path, ...(history ? ["--history"] : [])]), { out: (l: string) => out.push(l), raw, historyFetch, registry: quorumOnly, code: async () => record.wasmSha256 } as unknown as VerifyDeps);
    return { code, asked, text: out.join("\n") };
  };
  // Neither the RPC nor the archives answer: nothing passes, the run is incomplete.
  const old = await run(gone);
  assert.ok(old.asked > 0);
  assert.equal(old.code, INCOMPLETE);
  assert.match(old.text, new RegExp(`${record.attacks.length + record.honest.length} NOT checked`));
  assert.match(old.text, /error code of 27 attacks? .*rests? on the committed record alone/);
  const fresh = await run(rpcOf());
  assert.deepEqual([fresh.code, fresh.asked], [0, 0]);
  assert.doesNotMatch(fresh.text, /committed record alone/);
  const asked = await run(rpcOf(), ATTACKS_RECORD, true);
  assert.ok(asked.asked > 0, "--history asks the archives also while the RPC has the transactions");
  assert.equal(asked.code, INCOMPLETE);
  // One transaction forgotten: only that one is looked up.
  const target = record.attacks[2]!.hash;
  const one = await run(rpcOf((h, a) => (h === target ? { status: "NOT_FOUND", oldestLedger: 99_999_999 } : a)));
  assert.match(one.text, /[^0-9]1 NOT checked/);
  const dir = mkdtempSync(join(tmpdir(), "warrant-attacks-test-"));
  try {
    const bad = structuredClone(record);
    bad.attacks[0]!.hash = "ab".repeat(32);
    writeFileSync(join(dir, "r.json"), JSON.stringify(bad));
    assert.equal((await run(gone, join(dir, "r.json"))).code, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a recorded run's code is held to the pins, in the record and on the ledger", async () => {
  assert.equal(recordedCodeLine(record.wasmSha256).verdict, "ok");
  assert.equal(recordedCodeLine("ab".repeat(32)).verdict, "fail");
  const pins = JSON.parse(readFileSync(join(REPO_ROOT, "deployments", "warrant-wasm.json"), "utf8")) as { pins: { name: string; sha256: string; contracts: string[] }[] };
  const joint = readJointRecord(jointRecordPath());
  for (const r of [record, joint]) assert.ok(pins.pins.find((p) => p.sha256 === r.wasmSha256)?.contracts.includes(r.contract), `${r.contract} is in no pin: scripts/check-wasm-pins.mjs would not read it back`);
  const live = async (now: string | null) => (await liveCodeLines(record.contract, record.wasmSha256, async () => now)).map((l) => l.verdict);
  assert.deepEqual(await live(record.wasmSha256), ["ok"]);
  assert.deepEqual(await live("ab".repeat(32)), ["fail", "fail"]);
  assert.deepEqual(await live(pins.pins.find((p) => p.name === "warrant-dec18")!.sha256), ["warn", "fail"]);
  assert.deepEqual(await live(null), ["unchecked"]);
});

test("attacks: arguments of npm run attacks and of verify --attacks", () => {
  assert.deepEqual(parseAttacksArgs([], { WARRANT_DEMO_DIR: "/x" }).kind, "run");
  assert.deepEqual(parseAttacksArgs(["--record"]), { kind: "run", out: ATTACKS_RECORD });
  assert.deepEqual(parseAttacksArgs(["--check"]), { kind: "check", path: ATTACKS_RECORD });
  assert.deepEqual(parseAttacksArgs(["--check", "a.json"]), { kind: "check", path: "a.json" });
  assert.throws(() => parseAttacksArgs(["--force"]), /unknown option --force/);
  assert.equal(parseVerifyArgs(["--attacks"]).attacks, ATTACKS_RECORD);
  assert.throws(() => parseVerifyArgs(["--attacks", "--reference"]), /run it alone/);
  assert.equal(parseVerifyArgs(["--attacks", "--history"]).history, true);
  assert.throws(() => parseVerifyArgs(["--attacks", "--history", "--setup"]), /run it alone/);
});

test("attacks: each claim of the record, changed alone, is refused", () => {
  const id = record.attacks[2]!.id;
  const other = record.registry;
  const unsigned = (envelope: string) => {
    const tx = TransactionBuilder.fromXDR(envelope, TESTNET.passphrase);
    tx.signatures.length = 0;
    return tx.toXDR();
  };
  const cases: [string, (r: AttackRecord) => void, RegExp][] = [
    ["signature", (r) => (r.attacks[2]!.envelope = unsigned(r.attacks[2]!.envelope)), /outsider-votes: its envelope is not signed by its source/],
    ["function of an honest step", (r) => (r.honest.at(-1)!.function = "nothing"), /honest step .*it calls \w+, not nothing/],
    ["result", (r) => (r.attacks[2]!.result = "txSuccess"), /outsider-votes: its result is .*, not txSuccess/],
    ["link", (r) => (r.attacks[2]!.link = r.attacks[3]!.link), /outsider-votes: its link is for another/],
    ["an attack nobody planned", (r) => void r.attacks.push({ ...r.attacks[2]!, id: "made-up" }), /unknown: made-up/],
    ["one transaction twice", (r) => void r.honest.push(structuredClone(r.honest[0]!)), /names one transaction twice/],
    ["contract", (r) => (r.attacks[2]!.contract = other), /outsider-votes: its description/],
    ["role", (r) => (r.attacks[2]!.attacker.role = "x" as never), /outsider-votes: its description/],
    ["address", (r) => (r.attacks[2]!.attacker.address = Keypair.random().publicKey()), /outsider-votes: its description/],
    ["expected name", (r) => (r.attacks[2]!.expected.name = "Suspended"), /outsider-votes: it expects Suspended/],
    ["expected code", (r) => (r.attacks[2]!.expected.code = 22), /outsider-votes: it expects .*22/],
    ["error text", (r) => (r.attacks[2]!.onChain.error = "Error(Contract, #2)"), /outsider-votes: its diagnostic events say/],
  ];
  assert.equal(id, "outsider-votes");
  for (const [name, change, why] of cases) assert.match(after(change), why, name);
  const honestLine = (r: AttackRecord) => recordChecks(r).filter((l) => l.verdict === "ok" && /^honest path/.test(l.text)).length;
  assert.equal(honestLine(record), 1);
  const one = structuredClone(record);
  one.honest[1]!.link = "x";
  assert.equal(honestLine(one), 0, "one bad honest step: the line that vouches for all of them is gone");
  assert.equal(honestLine({ ...record, honest: [] }), 0);
});

test("attacks: an envelope that is not one contract call has no call to read, and a file that is not a record is refused", () => {
  const k = Keypair.random();
  const tx = (...ops: ReturnType<typeof Operation.payment>[]) => {
    const b = new TransactionBuilder(new Account(k.publicKey(), "1"), { fee: "100", networkPassphrase: TESTNET.passphrase });
    for (const o of ops) b.addOperation(o);
    return b.setTimeout(0).build().toXDR();
  };
  const pay = Operation.payment({ destination: k.publicKey(), asset: Asset.native(), amount: "1" });
  assert.throws(() => decodeCall(tx(pay)), /the operation is payment/);
  assert.throws(() => decodeCall(tx(pay, pay)), /not a single operation/);
  const dir = mkdtempSync(join(tmpdir(), "warrant-attacks-test-"));
  try {
    for (const over of [{ version: 2 }, { network: "public" }, { attacks: {} }, { honest: {} }]) {
      writeFileSync(join(dir, "r.json"), JSON.stringify({ ...record, ...over }));
      assert.throws(() => loadAttackRecord(join(dir, "r.json")), /is not a record of npm run attacks/, JSON.stringify(over));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("attacks on the testnet: another ledger, an RPC that does not say how far it reaches, and an honest step that differs", async () => {
  const [attack, honest] = [record.attacks[2]!.hash, record.honest[1]!.hash];
  const run = async (hash: string, patch: Record<string, unknown>) => chainChecks(record, rpcOf((h, a) => (h === hash ? { ...a, ...patch } : a)));
  assert.match((await run(attack, { ledger: 5 })).lines[2]!.text, /it is in ledger 5/);
  assert.equal((await run(attack, { ledger: 5 })).lines[2]!.verdict, "fail");
  const silent = await run(attack, { status: "NOT_FOUND", oldestLedger: undefined });
  assert.deepEqual([silent.lines[2]!.verdict, silent.gone], ["info", [attack]]);
  const bad = (await run(honest, { status: "FAILED" })).lines;
  assert.ok(bad.some((l) => l.verdict === "fail" && /^honest step/.test(l.text)));
  assert.ok(bad.some((l) => l.verdict === "ok" && l.text.includes(`${record.honest.length - 1} of ${record.honest.length} transactions succeeded`)));
  const old = (await run(honest, { status: "NOT_FOUND", oldestLedger: 99_999_999 })).lines;
  assert.ok(old.some((l) => l.verdict === "info" && /ledgers of 1 of/.test(l.text)));
  const none = (await chainChecks(record, rpcOf(() => ({ status: "NOT_FOUND", oldestLedger: 99_999_999 })))).lines;
  assert.ok(!none.some((l) => /succeeded on testnet/.test(l.text)));
});

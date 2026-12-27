/**
 * The record of npm run attacks (contracts/warrant/evidence/testnet-attacks.json):
 * it checks against itself without a network, a changed record does not, and
 * npm run verify -- --attacks never passes a transaction the RPC no longer has.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import type { RawRpc } from "@warrant/chain";

import { parseAttacksArgs } from "../../guardian/test/e2e/attacks.js";
import { ATTACKS, errorCode } from "../src/attacks/plan.js";
import { ATTACKS_RECORD, DEPLOY, attackTransactions, chainChecks, decodeCall, loadAttackRecord, recordChecks, type AttackRecord } from "../src/attacks/record.js";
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

test("attacks: at least 12 distinct attacks, each expecting an error the contract has", () => {
  assert.ok(ATTACKS.length >= 12);
  assert.equal(new Set(ATTACKS.map((a) => a.id)).size, ATTACKS.length);
  for (const a of ATTACKS) assert.ok(errorCode(a.error) > 0, a.id);
  assert.equal(errorCode("NotGuardian"), 1);
  assert.throws(() => errorCode("NoSuchError"), /no error NoSuchError/);
});

test("attacks: the committed record agrees with itself, one line per attack, every code read from the chain", () => {
  assert.deepEqual(failures(record), []);
  const lines = recordChecks(record);
  for (const a of ATTACKS) assert.ok(lines.some((l) => l.verdict === "ok" && l.text.startsWith(`${a.id}: `)), a.id);
  assert.ok(record.attacks.every((a) => a.onChain.code === a.expected.code));
  assert.ok(record.honest.length > 0);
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
  assert.equal(all.filter((t) => t.expected === "failed").length, ATTACKS.length);
  assert.equal(all.filter((t) => t.expected === "success").length, record.honest.length);
  assert.ok(all.every((t) => /^[0-9a-f]{64}$/.test(t.hash) && t.ledger > 0));
});

test("attacks on the testnet: a transaction the RPC has is checked; a success, another code or a missing one fails", async () => {
  const lines = await chainChecks(record, rpcOf());
  assert.ok(lines.every((l) => l.verdict === "ok"), JSON.stringify(lines.filter((l) => l.verdict !== "ok")));
  assert.match(lines[2]!.text, /FAILED on testnet in ledger \d+, with NotGuardian \(1\)/);
  const target = record.attacks[2]!.hash;
  const line = async (patch: Record<string, unknown>) => (await chainChecks(record, rpcOf((h, a) => (h === target ? { ...a, ...patch } : a))))[2]!;
  assert.deepEqual((await line({ status: "SUCCESS" })).verdict, "fail");
  assert.match((await line({ diagnosticEventsXdr: record.attacks[3]!.onChain.diagnosticEvents })).text, /the chain answered Error\(Contract, #8\)/);
  assert.equal((await line({ envelopeXdr: "AAAA" })).verdict, "fail");
  assert.equal((await line({ status: "NOT_FOUND" })).verdict, "fail", "the RPC keeps that ledger, so the transaction must be there");
  const bare = await line({ diagnosticEventsXdr: undefined });
  assert.equal(bare.verdict, "ok");
  assert.match(bare.text, /gave no error code/);
});

test("attacks on the testnet: once the RPC forgot the ledgers nothing passes, and verify --attacks ends incomplete, not green", async () => {
  const gone = rpcOf(() => ({ status: "NOT_FOUND", oldestLedger: 99_999_999 }));
  const lines = await chainChecks(record, gone);
  assert.ok(lines.every((l) => l.verdict === "unchecked" && /NOT checked/.test(l.text)));
  const run = async (raw: RawRpc, path = ATTACKS_RECORD) => {
    const out: string[] = [];
    const code = await runVerify(parseVerifyArgs(["--attacks", path]), { out: (l: string) => out.push(l), raw } as unknown as VerifyDeps);
    return { code, text: out.join("\n") };
  };
  const old = await run(gone);
  assert.equal(old.code, INCOMPLETE);
  assert.match(old.text, /19 NOT checked/);
  assert.equal((await run(rpcOf())).code, 0);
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

test("attacks: arguments of npm run attacks and of verify --attacks", () => {
  assert.deepEqual(parseAttacksArgs([], { WARRANT_DEMO_DIR: "/x" }).kind, "run");
  assert.deepEqual(parseAttacksArgs(["--record"]), { kind: "run", out: ATTACKS_RECORD });
  assert.deepEqual(parseAttacksArgs(["--check"]), { kind: "check", path: ATTACKS_RECORD });
  assert.deepEqual(parseAttacksArgs(["--check", "a.json"]), { kind: "check", path: "a.json" });
  assert.throws(() => parseAttacksArgs(["--force"]), /unknown option --force/);
  assert.equal(parseVerifyArgs(["--attacks"]).attacks, ATTACKS_RECORD);
  assert.throws(() => parseVerifyArgs(["--attacks", "--reference"]), /run it alone/);
});

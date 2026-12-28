/**
 * The recorded instance whose registry has no admin and no manager but the
 * quorum's contract (reference/no-admin.json, npm run no-admin-run), checked
 * with no network: the snapshot recomputes clean, and the registry's life is
 * read from the signed transactions of the record. What the registry says
 * today is npm run verify -- --instance reference/no-admin.json.
 */

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { Address, Keypair, StrKey, TransactionBuilder, scValToNative, xdr, type Transaction } from "@stellar/stellar-sdk";
import { TESTNET, loadInstance, resultName, warrantPins } from "@warrant/chain";

import { REPO_ROOT } from "../src/infra.js";
import { REGISTRY_BUILDS, registryAccessLines, type RegistryAccess } from "../src/registry-access.js";
import { parseSnapshot } from "../src/snapshot.js";
import { parseVerifyArgs, runVerify, type VerifyDeps } from "../src/verify.js";

interface Call {
  hash: string;
  ledger: number;
  source: string;
  call: string;
  args: string[];
  envelope: string;
  resultXdr: string;
}
interface Record {
  contract: string;
  registry: string;
  token: string;
  auditorId: number;
  operator: string;
  registryCalls: Call[];
  registryAfter: RegistryAccess;
  operatorRefusedInSimulation: { call: string; error: string }[];
  amountsOpened: string[];
  transactions: { what: string; hash: string; ledger: number }[];
}

const evidence = join(REPO_ROOT, "contracts/warrant/evidence");
const record = JSON.parse(readFileSync(join(evidence, readdirSync(evidence).find((f) => /^testnet-no-admin-.*\.json$/.test(f))!), "utf8")) as Record;
const instance = loadInstance(join(REPO_ROOT, "reference/no-admin.json"));
const snapshotPath = join(REPO_ROOT, "reference/no-admin-snapshot.json");
const builds = new Set(warrantPins(REPO_ROOT).map((p) => p.sha256));

test("no admin: the instance file, the snapshot and the record are of the same instance, and the snapshot recomputes with no failure and no warning", async () => {
  assert.ok(instance.deployed);
  const s = parseSnapshot(readFileSync(snapshotPath, "utf8"), snapshotPath);
  for (const x of [instance, s]) assert.deepEqual([x.contract, x.registry, x.token, x.auditorId], [record.contract, record.registry, record.token, record.auditorId]);
  const out: string[] = [];
  const offline = { out: (l: string) => out.push(l), root: REPO_ROOT, env: {}, reader: () => assert.fail("no network"), registry: () => assert.fail("no network"), sleep: async () => undefined } as unknown as VerifyDeps;
  assert.equal(await runVerify(parseVerifyArgs(["--snapshot", snapshotPath]), offline), 0);
  const text = out.join("\n");
  assert.match(text, /\b0 warnings .*0 failed/);
  assert.doesNotMatch(text, /WARN|FAIL/);
  assert.match(text, /state Published/);
  assert.match(text, /checked warrant/);
  assert.deepEqual(record.amountsOpened, ["180000000", "64000000"]);
});

/** What the signed envelope says, read here and not from the record's own words. */
function read(c: Call): { source: string; call: string; args: unknown[]; to: string | null; wasm: string | null } {
  const tx = TransactionBuilder.fromXDR(c.envelope, TESTNET.passphrase) as Transaction;
  assert.equal(tx.hash().toString("hex"), c.hash);
  assert.ok(tx.signatures.some((s) => Keypair.fromPublicKey(tx.source).verify(tx.hash(), s.signature())), `${c.call} is signed by its source`);
  assert.equal(resultName(c.resultXdr), "txSuccess: invokeHostFunctionSuccess");
  assert.equal(tx.operations.length, 1);
  const f = tx.operations[0]!.type === "invokeHostFunction" ? tx.operations[0]!.func : assert.fail("not a contract call");
  if (f.switch().name === "hostFunctionTypeCreateContractV2") {
    const v = f.createContractV2();
    return { source: tx.source, call: "deploy", args: v.constructorArgs().map((a: xdr.ScVal) => scValToNative(a)), to: null, wasm: v.executable().wasmHash().toString("hex") };
  }
  const i = f.invokeContract();
  return { source: tx.source, call: i.functionName().toString(), args: i.args().map((a) => scValToNative(a)), to: Address.fromScAddress(i.contractAddress()).toString(), wasm: null };
}

test("no admin: the registry was the operator's alone, got one manager, the contract, and lost the operator; the signed transactions say so", () => {
  const calls = record.registryCalls.map(read);
  const op = record.operator;
  assert.ok(StrKey.isValidEd25519PublicKey(op));
  assert.ok(calls.every((c) => c.source === op && (c.to === null || c.to === record.registry)));
  assert.equal(REGISTRY_BUILDS[calls[0]!.wasm!], "v0.8.0");
  assert.deepEqual(
    calls.map((c) => [c.call, ...c.args]),
    [
      ["deploy", op, op],
      ["grant_role", record.contract, "manager", op],
      ["renounce_role", "manager", op],
      ["renounce_admin"],
    ],
  );
  // Before any account registered with the token, so no transfer was ever made while the operator could change the key.
  const gone = record.registryCalls.at(-1)!.ledger;
  const registered = record.transactions.filter((t) => /^registered under auditor id/.test(t.what));
  assert.equal(registered.length, 2);
  assert.ok(registered.every((t) => t.ledger > gone));
});

test("no admin: what the registry said afterwards is judged as npm run verify judges it, and the operator was refused", () => {
  // The record is from before the role that administers `manager` was kept: alone it does not say that nobody is left.
  assert.deepEqual(registryAccessLines(record.registryAfter, record.contract, builds).map((l) => l.verdict), ["unchecked"]);
  // Its calls to the registry do: none is set_role_admin.
  assert.ok(record.registryCalls.every((c) => read(c).call !== "set_role_admin"));
  const lines = registryAccessLines({ ...record.registryAfter, roleAdmin: null }, record.contract, builds);
  assert.deepEqual(lines.map((l) => l.verdict), ["ok"]);
  assert.deepEqual([record.registryAfter.admin, record.registryAfter.managers], [null, [record.contract]]);
  assert.deepEqual(registryAccessLines({ ...record.registryAfter, roleAdmin: null, admin: record.operator }, record.contract, builds).map((l) => l.verdict), ["warn"]);
  assert.deepEqual(record.operatorRefusedInSimulation.map((x) => x.call), ["rotate_key", "register_key", "grant_role", "revoke_role"]);
  for (const x of record.operatorRefusedInSimulation) assert.match(x.error, /2000/, x.call);
});

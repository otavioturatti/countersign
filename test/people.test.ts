/**
 * The second instance of the reference instance's three guardians (reference/three-people.json, docs/EVIDENCE.md,
 * section 30), without network: its guardians are the same three accounts, the run's record and the snapshot are of that
 * instance and in the order the text says, and no mark is left to fill in. Today's state on the network is
 * npm run verify -- --instance reference/three-people.json.
 *
 * Run: npm run test:repo
 */

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

type Guardian = { index: number; address: string; x25519: string };
type Instance = { contract: string; registry: string; token: string; guardians: Guardian[] };
type Snapshot = Instance & { events: { name: string; txHash: string; ledger: number }[]; warrants: { status: { state: string; delivered: number[]; violations: number } }[]; refused?: { read?: { parts: unknown[] } } };
type RunRecord = {
  run: string;
  contract: string;
  registry: string;
  token: string;
  guardians: string[];
  registryCalls: { call: string; ledger: number }[];
  transactions: { what: string; ledger: number }[];
  verify: string[];
};

const EVIDENCE = "contracts/warrant/evidence";
const instance = (): Instance => JSON.parse(read("reference/three-people.json")) as Instance;

test("three people: the second instance has the same three guardians as the reference instance, and is another contract", () => {
  const [ours, reference] = [instance(), JSON.parse(read("reference/testnet.json")) as Instance];
  const accounts = (i: Instance): string[] => i.guardians.map((g) => g.address).sort();
  assert.equal(new Set(accounts(ours)).size, 3);
  assert.deepEqual(accounts(ours), accounts(reference), "docs/EVIDENCE.md, section 30, and the README say they are the same three accounts");
  for (const k of ["contract", "registry", "token"] as const) assert.notEqual(ours[k], reference[k], `the two instances share the ${k}`);
});

test("three people: the record and the snapshot are of that instance, and the registry was given up before any account registered", () => {
  const ours = instance();
  const files = readdirSync(join(ROOT, EVIDENCE)).filter((f) => /^testnet-three-people-.*\.json$/.test(f));
  assert.equal(files.length, 1, "one record of the run");
  const record = JSON.parse(read(`${EVIDENCE}/${files[0]!}`)) as RunRecord;
  const snapshot = JSON.parse(read("reference/three-people-snapshot.json")) as Snapshot;
  for (const x of [record, snapshot]) assert.deepEqual([x.contract, x.registry, x.token], [ours.contract, ours.registry, ours.token]);
  assert.deepEqual([...record.guardians].sort(), ours.guardians.map((g) => g.address).sort());
  assert.match(record.run, /step by step/, "a rehearsal, with one script as the three guardians, is not this run");
  assert.deepEqual(record.registryCalls.map((c) => c.call), ["deploy", "grant_role", "renounce_role", "renounce_admin"]);
  const keyed = snapshot.events.find((e) => e.name === "key_set")!.ledger;
  const gone = record.registryCalls.at(-1)!.ledger;
  const registered = record.transactions.filter((t) => t.what.startsWith("registered under auditor id"));
  assert.equal(registered.length, 2);
  assert.ok(record.registryCalls[2]!.ledger > keyed && registered.every((t) => t.ledger > gone), "key, then renunciation, then accounts");
  const last = snapshot.warrants.at(-1)!.status;
  assert.deepEqual([last.state, last.delivered.length, last.violations], ["Published", 2, 0]);
  assert.deepEqual(snapshot.refused?.read?.parts, [], "section 30 says no guardian posted a wrong part");
  assert.match(record.verify.at(-1)!, /\b0 warnings .*\b0 failed/);
});

test("three people: the documents have no mark left to fill in, and say the proofs of issue 1 are of the other instance", () => {
  // What only the run can say is written by a script from the recorded files, before this is published.
  const docs = ["README.md", ...readdirSync(join(ROOT, "docs")).filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`)];
  assert.deepEqual(docs.filter((d) => read(d).includes("AFTER-PEOPLE")), [], "still have a mark to fill in");
  const section = read("docs/EVIDENCE.md").split('<a id="same-three-people"></a>')[1] ?? "";
  assert.match(section.replace(/\s+/g, " "), /Those proofs name its contract, not this one: nobody signed one for this instance/);
});

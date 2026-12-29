/**
 * npm run tamper (src/tamper.ts) and what verify --snapshot says of a record that contradicts itself
 * (src/record-checks.ts). The records are the repository's own; each copy is altered in memory.
 */

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { REPO_ROOT } from "../src/infra.js";
import { recordContradictions } from "../src/record-checks.js";
import { parseSnapshot, type Snapshot } from "../src/snapshot.js";
import { CHANGES, counts, defaultRecords, evidenceOf, exitCode, merge, print, summaryText, tamper, type Report } from "../src/tamper.js";
import { liveDeps, parseVerifyArgs, runVerify } from "../src/verify.js";

const DEMO = join(REPO_ROOT, "fixtures/demo/snapshot.json");
const CHECKED_DEMO = join(REPO_ROOT, "contracts/warrant/evidence/testnet-demo-checked-dec27-snapshot.json");
const read = (f: string): Snapshot => parseSnapshot(readFileSync(f, "utf8"), f);
const all = [...defaultRecords(), CHECKED_DEMO];
const dir = mkdtempSync(join(tmpdir(), "tamper-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));

test("no recorded instance of the repository contradicts itself", () => {
  assert.ok(all.length >= 6);
  for (const f of all) assert.deepEqual(recordContradictions(read(f)), [], f);
});

/** What verify --snapshot let pass before src/record-checks.ts: the file holds the fact twice, or holds what gives it. */
const TWICE: [string, RegExp][] = [
  ["authority-key", /authority_proposed event/],
  ["taken-at", /taken at/],
  ["rejection-changed", /vote/],
  ["opened-at", /opened/],
  ["expires-at", /expires/],
  ["notice-at", /notice/],
  ["warrant-removed", /warrant \d+, which the record does not have/],
  ["sealed-commitment", /legal basis commitment/],
  ["rejected-scope", /scope_hash/],
  ["revealed-at", /revealed/],
  ["delivery-date", /delivery/],
  ["fault-removed", /blinded point 0/],
  ["event-tx", /transaction/],
  ["event-vote", /vote/],
  ["event-key", /key_set/],
  ["suspended-added", /generation 1/],
  ["authority-state", /authority_active/],
  ["confirmation", /dkg_confirmed/],
  ["transfer-ledger", /transfer/],
  ["extension", /notice_extended/],
];

test("each fact a record holds twice, altered in one place, is a contradiction on every record that has it", async (t) => {
  for (const [id, says] of TWICE) {
    await t.test(id, () => {
      const change = CHANGES.find((c) => c.id === id)!;
      let tried = 0;
      for (const f of all) {
        const s = read(f);
        if (!change.apply({ s, ev: null })) continue;
        tried += 1;
        const lines = recordContradictions(s);
        assert.ok(lines.some((l) => l.verdict === "fail" && says.test(l.text)), `${f}: ${lines.map((l) => l.text).join(" | ") || "nothing"}`);
      }
      assert.ok(tried > 0, "a record has it");
    });
  }
});

test("a record short of its events, or read while the chain went on, does not contradict itself", () => {
  const s = read(defaultRecords()[0]!);
  // The RPC forgets events after about 7 days.
  assert.deepEqual(recordContradictions({ ...s, events: [], txs: [] }), []);
  assert.deepEqual(recordContradictions({ ...s, events: s.events.filter((e) => e.name !== "warrant_vote") }), []);
  // The events are read after the ledger: one of a later ledger may be missing from the state.
  const later = { ...s.events.find((e) => e.name === "warrant_opened")!, ledger: s.ledger + 1, topics: [9] };
  assert.deepEqual(recordContradictions({ ...s, events: [...s.events, later], txs: [] }), []);
  // A transaction the RPC no longer had is a gap, not a contradiction.
  const vote = s.events.find((e) => e.name === "warrant_vote")!.txHash;
  assert.deepEqual(recordContradictions({ ...s, txs: s.txs.filter((x) => x.hash !== vote), gaps: [`transaction ${vote} not readable (older than the RPC window?)`] }), []);
});

test("npm run verify -- --snapshot exits 1 on a record that contradicts itself, and names the two places", async () => {
  const s = read(DEMO);
  s.warrants[0]!.warrant.expiresAt += 5;
  const file = join(dir, "snapshot.json");
  writeFileSync(file, JSON.stringify(s));
  const out: string[] = [];
  assert.equal(await runVerify(parseVerifyArgs(["--snapshot", file]), { ...liveDeps(), out: (l) => out.push(l) }), 1);
  assert.match(out.join("\n"), /FAIL .*warrant 1 expires at .*warrant_opened event says/);
});

test("npm run tamper on the recorded demo: the record passes, every change it can contradict is caught, the rest is listed", async () => {
  const r = await tamper([DEMO]);
  assert.deepEqual(r.controls.map((c) => c.code), [0]);
  assert.equal(r.controls[0]!.evidence, "fixtures/demo/evidence.json");
  assert.deepEqual(r.results.filter((x) => !x.beyond && !x.caught).map((x) => x.id), []);
  assert.deepEqual(r.results.filter((x) => x.beyond && x.caught).map((x) => x.id), [], "listed as beyond the record, and caught");
  for (const x of r.results.filter((y) => y.caught)) assert.ok(x.trials.every((t) => t.fails.length > 0 && t.crashed === undefined), `${x.id}: a check says it, not a crash`);
  assert.equal(exitCode(r), 0);
  const c = counts(r);
  assert.equal(c.kinds, c.caught + c.beyond);
  const out: string[] = [];
  print(r, (l) => out.push(l));
  assert.equal(out.at(-1), summaryText(r));
  assert.match(out.join("\n"), /exit 0 +the deadline, in the warrant and in its event alike/);
});

const report = (over: Partial<Report["results"][number]>, control = 0): Report => ({ controls: [{ record: "a", evidence: null, code: control, fails: [] }], results: [{ id: "x", what: "x", trials: [{ record: "a", code: 0, fails: [] }], caught: false, ...over }], absent: [] });

test("npm run tamper exits 1 when a change passes that should not, or when an untouched record fails", () => {
  assert.equal(exitCode(report({})), 1);
  assert.equal(exitCode(report({ beyond: "why" })), 0);
  assert.equal(exitCode(report({ caught: true })), 0);
  assert.equal(exitCode(report({ caught: true }, 1)), 1);
});

test("the reports of several records become one: a kind is caught only when it is caught in each", () => {
  const hit = report({ id: "state", what: "s", caught: true, trials: [{ record: "a", code: 1, fails: ["f"] }] });
  const miss = report({ id: "state", what: "s", trials: [{ record: "b", code: 0, fails: [] }] });
  const none: Report = { controls: [], results: [], absent: [{ id: "state", what: "s" }, { id: "fee", what: "f" }] };
  const m = merge([hit, none, miss]);
  assert.equal(m.controls.length, 2);
  assert.deepEqual(m.results.map((x) => [x.id, x.trials.length, x.caught]), [["state", 2, false]]);
  assert.deepEqual(m.absent.map((a) => a.id), ["fee"]);
  assert.equal(merge([hit, none]).results[0]!.caught, true);
});

test("an evidence package is used only for its own instance", () => {
  assert.equal(evidenceOf("C".padEnd(56, "A")), null);
  assert.match(evidenceOf(read(DEMO).contract)!, /fixtures.demo.evidence\.json$/);
});

test("the default records together have every kind of fact that npm run tamper alters", () => {
  assert.ok(defaultRecords().includes(DEMO), "the recorded demo has a violation, a suspension and an extension");
  const copies = defaultRecords().map((f) => () => ({ s: read(f), ev: JSON.parse(readFileSync(join(REPO_ROOT, "fixtures/demo/evidence.json"), "utf8")) }));
  assert.deepEqual(CHANGES.filter((c) => !copies.some((copy) => c.apply(copy()))).map((c) => c.id), []);
});

test("a verifier that stops on an error has caught nothing: the change counts as crashed, and the command fails", async () => {
  const breaks = (beyond?: string) => ({ id: "state", what: "the guardians", ...(beyond ? { beyond } : {}), apply: ({ s }: { s: Snapshot }) => ((s.guardians = null as never), true) });
  for (const change of [breaks(), breaks("why")]) {
    const r = await tamper([DEMO], [change]);
    assert.equal(r.controls[0]!.code, 0);
    assert.equal(r.results[0]!.caught, false);
    assert.match(r.results[0]!.trials[0]!.crashed!, /null/);
    for (const x of [r, merge([r])]) {
      assert.deepEqual(counts(x), { kinds: 1, caught: 0, missed: 0, beyond: 0, crashed: 1 });
      assert.equal(exitCode(x), 1);
    }
    const out: string[] = [];
    print(r, (l) => out.push(l));
    assert.match(out.join("\n"), /CRASHED +the guardians +1 +fixtures\/demo\/snapshot\.json: /);
    assert.match(out.at(-1)!, /1 kinds of change, 0 caught; .*; 1 crashed the verifier$/);
  }
});

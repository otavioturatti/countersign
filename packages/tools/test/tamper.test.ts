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
  ["authority-approvers", /authority_active event says \[/],
  ["authority-approvers-removed", /authority_active event says \[/],
  ["rotated", /key_set event/],
  ["key-date", /generation 1/],
  ["deploy-tx", /deployed/],
  ["late-removed", /warrant_late event/],
  ["late-date", /warrant_late event/],
  ["late-after", /late after/],
  ["extension-approvers", /notice_extended/],
  ["extension-date", /notice_extended/],
  ["violation-kind", /scope_violation event/],
  ["violation-date", /scope_violation event/],
  ["violation-count", /violations/],
  ["suspended-in", /suspended/],
  ["event-suspended", /guardian_suspended event/],
  ["event-item-checked", /item_checked event/],
  ["event-violations", /delivery_published event/],
  ["tx-date", /closed at/],
  ["ceremony-round", /dkg_round1 event/],
  ["warrant-epoch", /key ceremony/],
  ["event-auditor", /key_set event/],
  ["event-approvers", /warrant_approved event/],
  ["event-late", /warrant_late event/],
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
    assert.match(out.at(-1)!, /1 kinds of change, 0 caught; 0 missed among the kinds tried .*; 1 crashed the verifier$/);
  }
});

/** A copy of the recorded demo in a file of its own, altered first. */
const own = (name: string, alter: (s: Snapshot) => void): string => {
  const s = read(DEMO);
  alter(s);
  const file = join(dir, name);
  writeFileSync(file, JSON.stringify(s));
  return file;
};
const tried = async (id: string, file: string) => (await tamper([file], CHANGES.filter((c) => c.id === id))).absent.map((a) => a.id);

test("with a vote of every guardian there is nobody to lay a vote to: the change is not tried", async () => {
  const file = own("three.json", (s) => (s.warrants[0]!.warrant.approvals = [2, 1, 3]));
  assert.deepEqual(await tried("vote-changed", file), ["vote-changed"]);
});

test("a token with no code hash, and a change that leaves the copy as it was, are not tried", async () => {
  const file = own("asset.json", (s) => (s.tokenWiring!.token = { kind: "stellar-asset" } as never));
  assert.deepEqual(await tried("token-code", file), ["token-code"]);
  const r = await tamper([DEMO], [{ id: "none", what: "nothing", apply: () => true }]);
  assert.deepEqual([r.results.length, r.absent.length], [0, 1]);
});

const CHECKED = join(REPO_ROOT, "reference/checked-snapshot.json");
const event = (s: Snapshot, name: string) => s.events.find((e) => e.name === name)!;
const dataOf = (s: Snapshot, name: string) => event(s, name).data as Record<string, unknown>;
/** The comparisons of src/record-checks.ts that no kind of npm run tamper exercises. */
const OTHERS: [string, string, (s: Snapshot) => void, RegExp][] = [
  ["the second round of the key ceremony", DEMO, (s) => void s.dkg[0]!.shared.pop(), /dkg_round2 event/],
  ["the date of the key ceremony", DEMO, (s) => (s.dkg[0]!.updatedAt -= 5), /key ceremony/],
  ["the epoch", DEMO, (s) => (s.epoch += 1), /epoch 2/],
  ["the key said not to be in the registry", DEMO, (s) => (s.groupKey!.inRegistry = false), /key_set event/],
  ["the ledger of the deployment", DEMO, (s) => (s.deployedLedger! -= 1), /deployed in ledger/],
  ["an endorsement of the authority, in its event", DEMO, (s) => (dataOf(s, "authority_approval").guardian = 3), /authority_approval event/],
  ["an event of an authority the record does not have", DEMO, (s) => (event(s, "authority_active").topics = ["GNOBODY"]), /authority GNOBODY/],
  ["the transfer of a violation", DEMO, (s) => (s.warrants[0]!.violations[0]!.event.eventIndex += 1), /scope_violation event/],
  ["the index in a suspension's event", DEMO, (s) => (event(s, "guardian_suspended").topics = [3]), /no guardian 3/],
  ["a guardian that names a warrant and is not suspended", DEMO, (s) => (s.guardians[0]!.suspendedIn = 1), /is not suspended/],
  ["the items of a published delivery, in its event", DEMO, (s) => (dataOf(s, "delivery_published").items = 5), /delivery_published event says 5/],
  ["the size of the revealed scope, in its event", DEMO, (s) => (dataOf(s, "scope_revealed").items = 5), /scope_revealed event says 5/],
  ["the deliveries not published, in the status", DEMO, (s) => (s.warrants[0]!.status.unpublished = [1]), /not published/],
  ["the count of extensions, in the status", DEMO, (s) => (s.warrants[0]!.status.extensions = 0), /extension\(s\)/],
  ["the warrant the status is of", DEMO, (s) => (s.warrants[0]!.status.id = 9), /status\(\) of warrant 9/],
  ["the sunset date, in the status", DEMO, (s) => (s.warrants[0]!.status.sunsetAt = 1), /sunset/],
  ["a LATE mark before the warrant was late", DEMO, (s) => ((s.events = s.events.filter((e) => e.name !== "warrant_late")), (s.warrants[0]!.warrant.lateFlaggedAt! -= 60)), /it was late after/],
  ["a reveal date with no scope", DEMO, (s) => ((s.events = []), (s.warrants[0]!.scope = null)), /no revealed scope/],
  ["a part the contract took", CHECKED, (s) => void s.warrants[0]!.checked!.parts[0]!.parts.pop(), /part_accepted event/],
  ["the date of a false point", CHECKED, (s) => (s.warrants[1]!.checked!.faults[0]!.recordedAt -= 5), /point_checked event/],
  ["the date of a refused part", CHECKED, (s) => (s.refused!.read!.parts[0]!.closedAt = "2026-12-01T00:00:00Z"), /closed at/],
  ["the end of a generation of shares", DEMO, (s) => void s.generations!.push({ ...structuredClone(s.generations![0]!), generation: 2, reshare: 1, startedAt: 5 }), /generation 1 of the shares ended/],
  ["the start of a later generation", DEMO, (s) => void (s.generations!.push({ ...structuredClone(s.generations![0]!), generation: 2, reshare: 1, startedAt: 5 }), s.events.push({ ...event(s, "key_set"), name: "reshare_completed", topics: [1], data: {} })), /reshare_completed event/],
  ["the number of a generation", DEMO, (s) => (s.generations![0]!.generation = 2), /generation 2/],
];

test("every other fact compared between the record's two copies is a contradiction when one is altered", async (t) => {
  for (const [what, file, alter, says] of OTHERS) {
    await t.test(what, () => {
      const s = read(file);
      assert.deepEqual(recordContradictions(s), []);
      alter(s);
      const lines = recordContradictions(s).map((l) => l.text);
      assert.ok(lines.some((l) => says.test(l)), lines.join(" | ") || "nothing");
    });
  }
});

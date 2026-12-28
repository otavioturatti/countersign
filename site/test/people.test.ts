/**
 * The second instance of the three people (reference/three-people.json): nothing of it is on the page until it is in the
 * archive; once it is, it is one more demonstration, checked live, and the first screen names it only if the chain gives
 * it the reference instance's accounts. Never a word that their notes on GitHub are about it.
 */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import type { Archive, PeopleArchive } from "../src/archive.js";
import { archiveFromScript, archiveScript, notReady } from "../src/archive.js";
import { countOf } from "../src/live-check.js";
import { boot } from "../src/main.js";
import { REPO_ROOT } from "../src/paths.js";
import { PAGE_PINS } from "../src/recheck.js";
import { NO_ADMIN, RUNS, peopleRun, runsOf } from "../src/runs.js";
import { PEOPLE_FILE, loadArchive, loadPeopleFile, peopleEvidence, takePeople } from "../src/snapshot-cli.js";

import { FakeDocument, type FakeElement } from "./fake-dom.js";
import { rehearsal, withoutPeople } from "./people.js";
import { FIXTURES, callKey, loadRecording, replay } from "./rpc-fixture.js";

const real = loadArchive()!;
const base = withoutPeople(real);
const withPeople = (people: PeopleArchive): Archive => ({ ...base, people });
const MOUNTS = ["people", "check-body", "cases-line", "docket-body", "case-index", "cases"];

async function open(archive: Archive, fetchImpl?: typeof fetch) {
  const doc = new FakeDocument();
  for (const id of MOUNTS) {
    const el = doc.createElement("div");
    el.setAttribute("id", id);
    doc.body.appendChild(el);
  }
  const page = boot({ document: doc as unknown as Document, archive, href: "file:///x/site/index.html", fetch: fetchImpl, offline: !fetchImpl, defer: (f) => f(), sleep: async () => {} });
  await page.done;
  return { page, doc, at: (id: string): FakeElement => doc.getElementById(id)! };
}
const linksOf = (e: FakeElement) => e.all().filter((x) => x.tagName === "a").map((x) => x.getAttribute("href"));

test("with no reference/three-people.json in the archive nothing on the page names a second instance", async () => {
  const { page, doc, at } = await open(base);
  assert.equal(page.entries.length, RUNS.length + 1);
  assert.match(at("people").textContent, /posted from their own GitHub account\.$/);
  assert.doesNotMatch(doc.body.textContent, /second (instance|contract)|three-people/i);
  assert.equal(runsOf(undefined, [...PAGE_PINS]), RUNS);
});

test("with the reference instance's accounts, the first screen names the second contract in one sentence, linked to its case file", async () => {
  const { at } = await open(withPeople(rehearsal(base, true)));
  const text = at("people").textContent;
  assert.match(text, /^Three people hold the reference key: Sec\.Esp, kristen and Arthur\. Each name opens a note signed with that guardian's key and posted from their own GitHub account\. They also hold the key of a second contract, with the same accounts: there each part is checked as it is posted\.$/);
  assert.equal(linksOf(at("people")).at(-1), `#case-${NO_ADMIN}`);
  const file = at(`case-${NO_ADMIN}`);
  assert.match(file.byClass("demo-banner")[0]!.textContent, /^Demonstration\. Its guardians are the same three accounts as on the reference instance\. The notes they posted on GitHub name that contract, not this one\.$/);
  assert.match(file.textContent, /Guardian 2 kristen/);
  assert.doesNotMatch(file.textContent, /on one computer/);
});

test("the first screen says nothing of it when an account differs, and nothing of the checked parts before a warrant", async () => {
  const other = await open(withPeople(rehearsal(base, false)));
  assert.doesNotMatch(other.at("people").textContent, /second contract/);
  assert.match(other.at(`case-${NO_ADMIN}`).byClass("demo-banner")[0]!.textContent, /They are not the three of the reference instance\.$/);

  const none = rehearsal(base, true);
  none.record.snapshot!.warrants = [];
  assert.match((await open(withPeople(none))).at("people").textContent, /a second contract, with the same accounts\.$/);
});

test("without its key, or while an account can replace it, the instance is nowhere on the page", async () => {
  const change = (f: (p: PeopleArchive) => void) => {
    const p = { ...rehearsal(base, true) };
    // Another contract than those of runs.ts, so that nothing else on the page can name it.
    p.record.contract = "CD4SIYHGOZDD2HJGFHKZQ2NEXGVQTSIIPGGIB3RYCULZESIWBFUB6JVR";
    f(p);
    return p;
  };
  const cases: [RegExp, PeopleArchive][] = [
    [/have not made their key yet/, change((p) => Object.assign(p.record.snapshot!, { groupKey: null, registryKey: null }))],
    [/does not hold its guardians' key/, change((p) => Object.assign(p.record.snapshot!, { registryKey: null }))],
    [/not read as closed/, change((p) => Object.assign(p, { registryClosed: "" }))],
    [/could not be read/, change((p) => delete p.record.snapshot)],
  ];
  for (const [why, p] of cases) {
    assert.match(notReady(p.record, p.registryClosed)!, why);
    const { page, doc } = await open(withPeople(p));
    assert.equal(page.entries.length, RUNS.length + 1);
    assert.doesNotMatch(doc.body.textContent, /second (instance|contract)|three-people|CD4SIYHG/i);
  }
  const ready = change(() => {});
  assert.equal(notReady(ready.record, ready.registryClosed), null);
});

test("it is one demonstration more: second in the case files, in the register, with its result and its run's transactions", async () => {
  const people = rehearsal(base, true);
  // The same contract is also one of runs.ts here: it is listed once, as the instance its file names.
  const { page, at } = await open(withPeople(people));
  assert.equal(page.entries.length, RUNS.length + 1);
  const cases = at("cases").childNodes as FakeElement[];
  assert.equal(cases[1]!.getAttribute("id"), `case-${NO_ADMIN}`);
  assert.match(at("case-index").textContent, /2 A second instance, on the build warrant-dec27/);
  assert.match(at("docket-body").textContent, /Second instance warrant 1/);
  assert.match(at("check-body").textContent, /Second instance: /);
  const run = peopleRun(people, [...PAGE_PINS]);
  assert.deepEqual(run.recordedTxs, RUNS.find((r) => r.contract === NO_ADMIN)!.recordedTxs, "the run's evidence gives what runs.ts lists by hand for the same run");
  assert.match(run.summary, /gave up its two roles in the registry.* The contract checks each part/);
  // Without the run's evidence, or before a warrant, neither is said.
  const early = peopleRun({ ...people, evidence: null, recordedTxs: [], record: { ...people.record, snapshot: { ...people.record.snapshot!, warrants: [] } } }, [...PAGE_PINS]);
  assert.equal(early.summary, "A second contract with a key of its own, named in reference/three-people.json.");
});

/** The second instance as recorded: the rehearsal, and the real one once record.ts --people has written it. */
const recorded: [string, string, () => PeopleArchive][] = [
  ["the rehearsal", "rpc-no-admin.json", () => rehearsal(base, false)],
  ...(existsSync(join(FIXTURES, "rpc-three-people.json")) ? [["reference/three-people.json", "rpc-three-people.json", () => real.people!] as [string, string, () => PeopleArchive]] : []),
];
test("it is read live and checked, and with no network its archive is: the rehearsal, and the real one once recorded", async () => {
  for (const [what, fixture, people] of recorded) {
    const recs = [loadRecording("rpc-reference.json"), loadRecording(fixture)];
    // The page's one scan for every instance asks for other ledgers than the recording: it gets the recording's events.
    const events = Object.entries(recs[1]!.calls).find(([k]) => k.startsWith("getEvents "))![1] as { events: unknown[] };
    const empty: Record<string, unknown> = {
      getEvents: { events: events.events, cursor: "99999999999999999999-0", latestLedger: 6_500_000 },
      getLedgerEntries: { entries: [], latestLedger: 6_500_000 },
      getTransaction: { status: "NOT_FOUND" },
      simulateTransaction: { error: 'HostError: Error(WasmVm, MissingValue) "trying to invoke non-existent contract function"' },
    };
    const net = (async (_u: string | URL | Request, init?: RequestInit) => {
      const { id, method, params } = JSON.parse(String(init!.body)) as { id: number; method: string; params?: Record<string, unknown> };
      const hit = recs.find((r) => callKey(method, params) in r.calls)?.calls[callKey(method, params)];
      return Response.json({ jsonrpc: "2.0", id, result: hit ?? empty[method] });
    }) as typeof fetch;
    const contract = people().record.contract;
    const live = (await open(withPeople(people()), net)).page.entries.find((e) => e.contract === contract)!;
    assert.equal(live.liveError, null, what);
    assert.equal(live.report!.live, true);
    const c = countOf(live.report!);
    assert.ok(c.live.made > 10);
    assert.deepEqual([c.live.failed.length, c.archive.failed.length], [0, 0], what);
    const off = (await open(withPeople(people()))).page.entries.find((e) => e.contract === contract)!;
    assert.equal(off.report!.live, false);
    const o = countOf(off.report!);
    assert.deepEqual([o.live.made, o.archive.failed.length], [0, 0], what);
  }
});

test("site:snapshot --people reads the instance its file names; with no file it adds nothing, and the archive keeps the rest as it was", async () => {
  const root = mkdtempSync(join(tmpdir(), "countersign-people-"));
  mkdirSync(join(root, "reference"));
  mkdirSync(join(root, "contracts/warrant/evidence"), { recursive: true });
  const rpc = replay(loadRecording("rpc-no-admin.json"));
  assert.deepEqual(await takePeople(rpc, base, root, false), { people: null, why: "reference/three-people.json is not in the repository", conflicts: [] });
  const file = JSON.parse(readFileSync(join(REPO_ROOT, "reference/no-admin.json"), "utf8")) as Record<string, unknown>;
  assert.deepEqual(peopleEvidence(file, root), { evidence: null, recordedTxs: [{ hash: file.deployTx, what: "The operator deploys the Countersign contract" }, { hash: file.grantTx, what: "The operator makes the contract a manager of the registry" }] });
  writeFileSync(join(root, PEOPLE_FILE), JSON.stringify({ ...file, contract: null }));
  await assert.rejects(takePeople(rpc, base, root, false), /names no contract/);
  const kept = archiveFromScript(archiveScript(withPeople(rehearsal(base, false))));
  assert.deepEqual(withoutPeople(kept), base);
  assert.equal(kept.people!.record.contract, NO_ADMIN);
});

test("an instance in the archive is that of reference/three-people.json as it is now, ready to be shown, and there once the run's evidence is (after a change: npm run site:snapshot -- --people)", () => {
  const how = "run npm run site:snapshot -- --people";
  const file = loadPeopleFile();
  if (!real.people) {
    // The file is there before the key is. Once the run has written its evidence, the page must have the instance.
    assert.equal(file && peopleEvidence(file).evidence, null, how);
    return;
  }
  assert.deepEqual(real.people.file, file, how);
  assert.equal(real.people.record.contract, file!.contract, how);
  assert.equal(notReady(real.people.record, real.people.registryClosed), null);
  assert.deepEqual({ evidence: real.people.evidence, recordedTxs: real.people.recordedTxs }, peopleEvidence(file!), how);
});

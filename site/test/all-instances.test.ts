/**
 * The page checks by itself when it opens: the reference instance, then the
 * recorded demonstrations as they arrive, each counted by the same rules. A
 * violation the contract recorded is a warning, as in the command line, never
 * a failed check; an instance that cannot be checked is named with the reason.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { factLines, pinnedBuilds } from "../../packages/tools/src/facts.js";
import { eventKey, parseSnapshot } from "../../packages/tools/src/snapshot.js";
import { tally } from "../../packages/tools/src/ui.js";
import { countOf, demosVerdict, readCheck, recordedCheck, type DemoResult } from "../src/live-check.js";
import { boot, type Page } from "../src/main.js";
import { mergeRecord } from "../src/merge.js";
import { PAGE_PINS } from "../src/recheck.js";
import { RUNS } from "../src/runs.js";
import { loadArchive } from "../src/snapshot-cli.js";

import { FakeDocument, type FakeElement } from "./fake-dom.js";
import { withoutPeople } from "./people.js";
import { callKey, loadRecording } from "./rpc-fixture.js";

const archive = withoutPeople(loadArchive()!);
const RECORDINGS = ["rpc-reference.json", "rpc-full-demo.json", "rpc-pop.json"].map(loadRecording);
const [FULL, POP] = [RECORDINGS[1]!.contract, RECORDINGS[2]!.contract];
const nameOf = (contract: string) => RUNS.find((r) => r.contract === contract)!.name;

/**
 * A testnet with the reference instance, two demonstrations and nothing else: the other instances' entries have expired.
 * `fail`: the HTTP status for a request, or null to answer it.
 */
function network(fail: (method: string, params: any) => number | null = () => null) {
  const asked: string[] = [];
  const f = (async (_url: string | URL | Request, init?: RequestInit) => {
    const { id, method, params } = JSON.parse(String(init!.body)) as { id: number; method: string; params?: any };
    asked.push(method);
    const status = fail(method, params);
    if (status !== null) return new Response("", { status });
    const key = callKey(method, params);
    const known = RECORDINGS.find((r) => key in r.calls)?.calls[key];
    const result =
      known ??
      ({
        getEvents: { events: [], cursor: "99999999999999999999-0", latestLedger: 6_475_900 },
        getLedgerEntries: { entries: [], latestLedger: 6_475_900 },
        getTransaction: { status: "NOT_FOUND" },
        simulateTransaction: { error: 'HostError: Error(WasmVm, MissingValue) "trying to invoke non-existent contract function"' },
      } as Record<string, unknown>)[method];
    return Response.json({ jsonrpc: "2.0", id, result });
  }) as typeof fetch;
  return { fetch: f, asked };
}

function open(fetchImpl: typeof fetch | undefined): { page: Page; panel: FakeElement; doc: FakeDocument } {
  const doc = new FakeDocument();
  for (const id of ["check-body", "cases"]) {
    const el = doc.createElement("div");
    el.setAttribute("id", id);
    doc.body.appendChild(el);
  }
  const page = boot({ document: doc as unknown as Document, archive, href: "file:///x/site/index.html", fetch: fetchImpl, offline: false, defer: (f) => f(), sleep: async () => {} });
  return { page, panel: doc.getElementById("check-body")!, doc };
}
const demos = (panel: FakeElement) => panel.byClass("check-demos")[0]!;

test("nobody presses anything: the page opens, checks the reference instance and shows the count, and the button offers it again", async () => {
  const { page, panel } = open(network().fetch);
  await page.done;
  assert.match(panel.textContent, /50 checks against the Stellar testnet, just now: 50 ok, 0 warnings, 0 failed\./);
  assert.equal(panel.all().find((e) => e.tagName === "button")!.textContent, "Check again");
});

test("the demonstrations follow in a second line: live and archived apart, warnings not failures, the ones left out named", async () => {
  const { page, panel } = open(network().fetch);
  await page.done;
  const box = demos(panel);
  const reports = page.entries.filter((e) => e.role === "demo" && e.report);
  assert.equal(reports.length, 11);
  const live = reports.filter((e) => e.report!.live);
  assert.deepEqual(live.map((e) => e.contract).sort(), [FULL, POP].sort());
  const sum = (f: (c: ReturnType<typeof countOf>) => number) => reports.reduce((n, e) => n + f(countOf(e.report!)), 0);
  const made = sum((c) => c.live.made);
  assert.ok(made > 0 && sum((c) => c.archive.made) > made);
  assert.ok(box.textContent.includes(`And ${made} checks on 2 demonstrations: ${sum((c) => c.live.passed)} ok, ${sum((c) => c.live.warned.length)} warnings, 0 failed.`), box.textContent.slice(0, 600));
  assert.ok(box.textContent.includes(`${sum((c) => c.archive.made)} more checks rest on the archive kept in the repository: ${sum((c) => c.archive.passed)} ok`), box.textContent.slice(0, 900));
  assert.match(box.textContent, /Warnings: misbehaviour or lateness provoked here and recorded, a refused part, a build since replaced, or an account that can still replace the registry's key\./);
  // Nothing failed: the calm colour, one line, and the rest inside the closed list, whose first line says what was left out.
  assert.equal(box.byClass("tag-ok").length, 1);
  assert.equal(box.byClass("tag-warn").length, 0);
  const closed = box.all().find((e) => e.tagName === "details")!;
  assert.equal(box.all().filter((e) => e.tagName === "p").length - closed.all().filter((e) => e.tagName === "p").length, 1);
  assert.match(closed.childNodes[0]!.textContent, /^See each demonstration's result$/);
  assert.equal(closed.byClass("demo-more")[0]!.textContent, "Not in the count above: 3 of the 14 demonstrations not counted, 1 check not made: a transfer is older than the RPC keeps.");
  for (const note of [/more checks rest on the archive/, /could not be made/, /3 are not counted/]) assert.match(closed.textContent, note);
  // What a replaced build lacks is in the case files; here it is said once that builds were replaced.
  assert.doesNotMatch(box.textContent, /it lacks/);
  assert.equal(box.textContent.match(/on a build since replaced by warrant-dec20;/g)!.length, 1);
  // Three runs are of builds the checks cannot read: each is named, none is counted.
  for (const r of RUNS.filter((x) => !archive.records[x.contract]!.snapshot)) assert.ok(box.textContent.includes(r.name), r.name);
  assert.match(box.textContent, /3 are not counted/);
  // One closed entry per demonstration, with a link to its case file.
  assert.equal(box.byClass("demo-result").length, 14);
  for (const r of RUNS) assert.ok(box.all().some((e) => e.getAttribute("href") === `#case-${r.contract}`), r.name);
});

test("the case file and the top line give the same result for a demonstration", async () => {
  const { page } = open(network().fetch);
  await page.done;
  for (const e of page.entries.filter((x) => x.report)) {
    const c = countOf(e.report!);
    assert.deepEqual([e.recheck!.ok, e.recheck!.warn, e.recheck!.fail], [c.live.passed + c.archive.passed, c.live.warned.length + c.archive.warned.length, c.live.failed.length + c.archive.failed.length], e.contract);
  }
});

test("a demonstration the RPC fails to answer for is named, and does not stop the others", async () => {
  const wasm = RECORDINGS[1]!.calls;
  const only = new Set(Object.keys(wasm).filter((k) => k.startsWith("getLedgerEntries") && !Object.keys(RECORDINGS[0]!.calls).includes(k)));
  const { page, panel } = open(network((m, p) => (only.has(callKey(m, p)) ? 503 : null)).fetch);
  await page.done;
  assert.equal(page.live.state, "done");
  assert.match(panel.textContent, /50 checks against the Stellar testnet, just now: 50 ok, 0 warnings, 0 failed/);
  const box = demos(panel).textContent;
  assert.match(box, new RegExp(`${nameOf(FULL).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}: could not be read just now.*HTTP 503`));
  assert.match(box, /And \d+ checks on 1 demonstration: /);
  assert.equal(demos(panel).byClass("tag-warn").length, 1);
});

test("with no network both lines say so, on their own, and nothing is called live", async () => {
  const down = (async () => {
    throw new TypeError("Failed to fetch");
  }) as typeof fetch;
  for (const f of [down, undefined]) {
    const { page, panel } = open(f);
    await page.done;
    assert.match(panel.textContent, /Nothing was checked against the network/);
    assert.match(demos(panel).textContent, /The recorded state of 11 demonstrations: \d+ checks, \d+ ok, \d+ warnings, 0 failed\./);
    assert.doesNotMatch(panel.textContent, /just now: /);
    assert.equal(panel.byClass("src-live").length, 0);
  }
});

test("pressed again, the reference instance is checked again and the demonstrations' line stays", async () => {
  const net = network();
  const { page, panel } = open(net.fetch);
  await page.done;
  const before = net.asked.length;
  const button = panel.all().find((e) => e.tagName === "button")!;
  button.click();
  while (!/again/.test(button.textContent) || net.asked.length === before) await new Promise((r) => setTimeout(r, 5));
  await page.checked();
  assert.match(panel.textContent, /50 ok, 0 warnings, 0 failed\./);
  assert.match(demos(panel).textContent, /And \d+ checks on 2 demonstrations: /);
});

const demo = (contract: string): DemoResult => ({ name: nameOf(contract), contract, report: { ...recordedCheck(archive.records[contract]!, PAGE_PINS)!, live: true } });
const asLive = (d: DemoResult): DemoResult => ({ ...d, report: { ...d.report!, groups: d.report!.groups.map((g) => ({ ...g, items: g.items.map((x) => ({ ...x, from: "live" as const })) })) } });

test("while they arrive the line says how many have, and shows no count that will change, unless one failed", () => {
  assert.equal(demosVerdict([], 12, false).head, "And the demonstrations: reading them now.");
  const one = asLive(demo(FULL));
  const c = countOf(one.report!);
  assert.ok(c.live.made > 0);
  assert.equal(demosVerdict([one], 12, false).head, "And the demonstrations: reading them now, 1 of 12 done.");
  // A failure does not wait for the others.
  const items = one.report!.groups[0]!.items;
  const bad = { ...one, report: { ...one.report!, groups: [{ title: "", items: [...items, { ...items[0]!, verdict: "fail" as const, from: "live" as const }] }] } };
  const v = demosVerdict([bad], 12, false);
  assert.match(v.head, /so far: .* 1 failed\.$/);
  assert.equal(v.tone, "bad");
});

test("the line on the warnings names only the kinds there are, and never explains away one it does not know", () => {
  const d = asLive(demo(FULL));
  assert.equal(demosVerdict([d], 1, true).notes[0], "Warnings: misbehaviour or lateness provoked here and recorded, or a build since replaced.");
  d.report!.groups[0]!.items[0]!.verdict = "warn";
  assert.match(demosVerdict([d], 1, true).notes[0]!, /, or of another kind \(1, named below\)\.$/);
});

test("a failed check in a demonstration is red and in the headline", () => {
  const d = asLive(demo(FULL));
  d.report!.groups[0]!.items[0]!.verdict = "fail";
  const v = demosVerdict([d], 1, true);
  assert.equal(v.tone, "bad");
  assert.match(v.head, /1 failed\.$/);
  // A failure on an archived fact is not in the live count, so its line stays in the open.
  const a = asLive(demo(FULL));
  Object.assign(a.report!.groups[0]!.items[0]!, { verdict: "fail", from: "archive" });
  const w = demosVerdict([a], 1, true);
  assert.equal(w.tone, "bad");
  assert.match(w.more.join(" "), /1 more check rests on the archive kept in the repository: 0 ok, 0 warnings, 1 failed/);
});

test("in a demonstration read live, a check that needed an archived transfer is the archive's, and a transfer the read refused is not used", () => {
  const shown = archive.records[FULL]!;
  const keys = new Set(shown.snapshot!.transfers.map((t) => eventKey(t.event)));
  assert.ok(keys.size > 0);
  const c = countOf(readCheck(shown, shown, keys, PAGE_PINS, [])!);
  assert.ok(c.archive.made > 0 && c.live.made > 0);
  assert.equal(countOf(readCheck(shown, shown, new Set(), PAGE_PINS, [])!).archive.made, 0);
  const refused = structuredClone(shown);
  refused.snapshot!.transfers = [];
  const r = countOf(readCheck(shown, refused, new Set(), PAGE_PINS, [])!);
  assert.equal(r.archive.made, 0);
  assert.ok(r.skipped.length > 0);
});

test("the seal is drawn in once: when the page redraws it, nothing fades again", async () => {
  const doc = new FakeDocument();
  const el = doc.createElement("div");
  el.setAttribute("id", "reference-body");
  doc.body.appendChild(el);
  const page = boot({ document: doc as unknown as Document, archive, href: "file:///x/site/index.html", fetch: network().fetch, offline: false, defer: (f) => f(), sleep: async () => {} });
  assert.equal(el.getAttribute("class"), null);
  await page.done;
  assert.equal(el.getAttribute("class"), "seal-still");
});

test("the checked run: the page counts the recorded state as npm run verify does, its two sealed and published orders and the false point included", () => {
  const run = RUNS.find((r) => r.name === "Checked delivery")!;
  const recorded = parseSnapshot(readFileSync(new URL("../../reference/checked-snapshot.json", import.meta.url), "utf8"));
  assert.equal(run.contract, recorded.contract);
  const verify = tally(factLines(recorded, pinnedBuilds()));
  const { archive: counted, skipped } = countOf(recordedCheck(archive.records[run.contract]!, PAGE_PINS)!);
  assert.deepEqual([counted.passed, counted.warned.length, counted.failed.length, skipped.length], [verify.ok, verify.warn, verify.fail, verify.unchecked]);
  const refused = counted.warned.filter((x) => /^REFUSED PART: /.test(x.text));
  assert.equal(refused.length, 5, "the parts the run posted as attacks, from the failed transactions");
  assert.deepEqual(counted.warned.filter((x) => !refused.includes(x)).map((x) => x.text.slice(0, 46)), ["VIOLATION of the authority: blinded point 0 is"]);
});

test("the browser does not read Horizon: a live read keeps the refused parts the archive found, says they are the archive's, and that nobody looked since", () => {
  const kept = archive.records[RUNS.find((r) => r.name === "Checked delivery")!.contract]!;
  const { refused, ...state } = kept.snapshot!;
  const live = { ...kept, snapshot: { ...state, ledger: state.ledger + 5_000 } };
  const { record } = mergeRecord(kept, live);
  assert.deepEqual(record.snapshot!.refused, refused);
  const items = readCheck(record, live, new Set(), PAGE_PINS, [])!.groups.flatMap((g) => g.items);
  const parts = items.filter((x) => /^REFUSED PART: /.test(x.text));
  assert.deepEqual([parts.length, ...new Set(parts.map((x) => x.from))], [5, "archive"]);
  assert.ok(items.some((x) => x.from === "live" && x.verdict === "ok"));
  const report = readCheck(record, live, new Set(), PAGE_PINS, [])!;
  const missing = countOf(report).skipped.length;
  assert.equal(demosVerdict([{ name: "Checked delivery", contract: kept.contract, report }], 1, true).notes[0], `Not in the count above: ${missing} ${missing === 1 ? "check" : "checks"} not made: newer refusals need npm run verify.`);
  assert.ok(items.some((x) => x.verdict === "unchecked" && /^refused parts after ledger \d+ were NOT looked for/.test(x.text)));
});

test("weeks later, when the RPC keeps no event of any instance: the state is read live, the rest is the archive's, and nothing looks like a failure", async () => {
  const cut = 6_600_000;
  const now = network();
  const forgot = (async (url: string, init?: RequestInit) => {
    const { id, method } = JSON.parse(String(init!.body)) as { id: number; method: string };
    const answers: Record<string, unknown> = {
      getHealth: { status: "healthy", oldestLedger: cut, latestLedger: cut + 120_960, ledgerRetentionWindow: 120_960 },
      getEvents: { events: [], cursor: "99999999999999999999-0", latestLedger: cut + 120_960, oldestLedger: cut },
      getTransaction: { status: "NOT_FOUND" },
    };
    return method in answers ? Response.json({ jsonrpc: "2.0", id, result: answers[method] }) : now.fetch(url, init);
  }) as typeof fetch;
  const { page, panel, doc } = open(forgot);
  await page.done;
  assert.match(panel.byClass("check-head")[0]!.textContent, /^48 checks against the Stellar testnet, just now: 48 ok, 0 warnings, 0 failed\.$/);
  assert.match(panel.byClass("check-head")[0]!.getAttribute("class")!, /tag-ok/);
  const every = panel.byClass("check-all")[0]!;
  assert.match(every.textContent, /2 more compare the ledger with a transfer from the repository's archive/);
  assert.doesNotMatch(panel.textContent.replace(every.textContent, ""), /2 more compare/);
  assert.equal(demos(panel).byClass("tag-ok").length, 1);
  const reference = page.entries.find((e) => e.role === "reference")!;
  assert.equal(reference.comparison!.agreement, "match");
  assert.equal(reference.comparison!.events.matched, 0);
  const file = doc.getElementById(`case-${reference.contract}`)!;
  const agree = file.byClass("agree")[0]!.textContent;
  assert.match(agree, /^Archive = chain (\d+) of \1 permanent facts read the same live as in the archive; 45 event\(s\) are older than the RPC's 7 days and come from the repository's archive\. From a clone, npm run verify -- --reference --history looks for the recorded transactions/);
  const stamp = file.byClass("recheck")[0]!.textContent;
  assert.match(stamp, /^Rechecked here .*50 ok, 0 warning\(s\)/);
  // The seal still says who delivered: the contract's own state.
  const given = (r: typeof reference.live) => r!.snapshot!.warrants.map((w) => w.deliveries.map((d) => d.guardian));
  assert.deepEqual(given(reference.live), given(archive.reference.record));
  assert.ok(given(reference.live).every((g) => g.length === 2));
});

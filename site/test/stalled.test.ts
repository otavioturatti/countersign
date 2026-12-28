/**
 * A testnet that stops answering: a request nobody answers, an answer whose
 * body never arrives, one demonstration that stays silent. Every wait ends,
 * nothing holds the others, and the page says what it could not read.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { boot, type Page } from "../src/main.js";
import { RpcError, makeRpc, withDeadline } from "../src/rpc.js";
import { RUNS } from "../src/runs.js";
import { loadArchive } from "../src/snapshot-cli.js";

import { FakeDocument, type FakeElement } from "./fake-dom.js";
import { withoutPeople } from "./people.js";
import { callKey, loadRecording } from "./rpc-fixture.js";

const archive = withoutPeople(loadArchive()!);
const RECORDINGS = ["rpc-reference.json", "rpc-full-demo.json", "rpc-pop.json"].map(loadRecording);
const [REFERENCE, FULL, POP] = RECORDINGS as [(typeof RECORDINGS)[0], (typeof RECORDINGS)[0], (typeof RECORDINGS)[0]];
const nameOf = (contract: string) => RUNS.find((r) => r.contract === contract)!.name;

type Silence = "answers" | "never" | "no body";
const never = new Promise<never>(() => {});
/** An answer whose headers came and whose body does not. */
const headersOnly = () => ({ ok: true, status: 200, json: () => never }) as unknown as Response;

/** The recorded testnet; `silence` says which requests get no answer. The signal is ignored on purpose: the page must not depend on it. */
function network(silence: (method: string, key: string) => Silence): typeof fetch {
  return (async (_url: string | URL | Request, init?: RequestInit) => {
    const { id, method, params } = JSON.parse(String(init!.body)) as { id: number; method: string; params?: any };
    const key = callKey(method, params);
    const how = silence(method, key);
    if (how === "never") return never;
    if (how === "no body") return headersOnly();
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
}

function open(fetchImpl: typeof fetch, href = "file:///x/site/index.html"): { page: Page; panel: FakeElement; button: () => FakeElement } {
  const doc = new FakeDocument();
  for (const id of ["check-body", "cases"]) {
    const el = doc.createElement("div");
    el.setAttribute("id", id);
    doc.body.appendChild(el);
  }
  const page = boot({ document: doc as unknown as Document, archive, href, fetch: fetchImpl, offline: false, defer: (f) => f(), sleep: async () => {}, limits: { request: 40 } });
  const panel = doc.getElementById("check-body")!;
  return { page, panel, button: () => panel.all().find((e) => e.tagName === "button")! };
}

const onlyPop = (key: string) => key in POP.calls && !(key in FULL.calls) && !(key in REFERENCE.calls);

for (const [what, answer] of [["nobody answers", () => never], ["whose body never arrives", async () => headersOnly()]] as const) {
  test(`a request ${what} ends at its limit, each time it is tried`, { timeout: 5_000 }, async () => {
    let asked = 0;
    const rpc = makeRpc({ fetch: (() => ((asked += 1), answer())) as unknown as typeof fetch, attempts: 3, timeoutMs: 20, sleep: async () => {} });
    await assert.rejects(rpc("getHealth"), (e: unknown) => e instanceof RpcError && /getHealth: no answer from the testnet in 0\.02 s/.test(e.message));
    assert.equal(asked, 3);
  });
}

test("a deadline ends the request under way and every one after it", { timeout: 5_000 }, async () => {
  let asked = 0;
  const rpc = withDeadline((method) => ((asked += 1), method === "quick" ? Promise.resolve(1) : never), 60);
  assert.equal(await rpc("quick"), 1);
  await assert.rejects(rpc("slow"), /slow: the testnet took longer than 0\.06 s to answer/);
  await assert.rejects(rpc("quick"), RpcError);
  assert.equal(asked, 2);
});

test("time the page did not run is not held against the testnet", { timeout: 10_000 }, async () => {
  const slow = withDeadline(() => new Promise((r) => setTimeout(() => r("late"), 150)), 1_000);
  const answer = slow("getHealth");
  // The whole page stops, as when a computer sleeps: longer than the limit.
  const until = Date.now() + 1_500;
  while (Date.now() < until);
  assert.equal(await answer, "late");
  assert.equal(await slow("getHealth"), "late");
});

for (const how of ["never", "no body"] as const) {
  test(`a testnet that never answers (${how}) leaves a clear state, not a wait: the recorded results and the button`, { timeout: 120_000 }, async () => {
    const { page, panel, button } = open(network(() => how));
    await page.done;
    assert.equal(page.live.state, "failed");
    assert.match(panel.textContent, /The testnet could not be read just now\./);
    // The method that was waited for is in the lists below, not in what every visitor reads.
    assert.match(panel.byClass("check-status")[0]!.textContent, /No answer from the testnet in 0\.04 s\. Nothing was checked/);
    assert.doesNotMatch(panel.byClass("check-status")[0]!.textContent, /getLatestLedger|getHealth|simulateTransaction/);
    assert.match(panel.textContent, /Nothing was checked against the network\. Press Check again to try once more\./);
    assert.match(panel.textContent, /The recorded state of \d+ demonstrations: \d+ checks/);
    assert.match(panel.textContent, /\d+ demonstrations could not be read from the testnet just now/);
    assert.doesNotMatch(panel.textContent, /reading them now|Checking\.\.\./);
    assert.equal(button().textContent, "Check again");
    assert.equal(button().getAttribute("aria-disabled"), "false");
  });
}

test("the reference instance's file that never arrives does not hold the check", { timeout: 120_000 }, async () => {
  const f = network(() => "answers");
  const { page, panel } = open(((url: string, init?: RequestInit) => (String(url).endsWith("reference/testnet.json") ? never : f(url, init))) as typeof fetch, "https://example.org/site/index.html");
  await page.done;
  assert.match(panel.textContent, /50 checks against the Stellar testnet, just now: 50 ok, 0 warnings, 0 failed\./);
});

test("one silent demonstration holds neither the first line nor the others; it is named, and Check again reads it", { timeout: 240_000 }, async () => {
  let silent = true;
  const { page, panel, button } = open(network((_m, key) => (silent && onlyPop(key) ? "no body" : "answers")));
  await page.done;
  assert.match(panel.textContent, /50 checks against the Stellar testnet, just now: 50 ok, 0 warnings, 0 failed\./);
  assert.match(panel.textContent, /And \d+ checks on 1 demonstration: /);
  const line = panel.byClass("demo-more").map((x) => x.textContent).find((x) => x.includes("could not be read from the testnet"))!;
  assert.match(line, new RegExp(`${nameOf(POP.contract)}.*the \\d+ checks? on (its|their) recorded state stands? in, counted with the archive\\. Press Check again to try once more\\.`));
  assert.match(panel.textContent, /no answer from the testnet in 0\.04 s/);
  assert.ok(page.entries.find((e) => e.contract === FULL.contract)!.live);
  assert.equal(page.entries.find((e) => e.contract === POP.contract)!.live, null);

  silent = false;
  button().click();
  await page.checked();
  await page.done;
  assert.ok(page.entries.find((e) => e.contract === POP.contract)!.live);
  assert.equal(page.entries.find((e) => e.contract === POP.contract)!.liveError, null);
  assert.match(panel.textContent, /And \d+ checks on 2 demonstrations: /);
  assert.doesNotMatch(panel.textContent, new RegExp(`${nameOf(POP.contract)}: could not be read just now`));
});

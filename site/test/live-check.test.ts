/**
 * "Check it now": the count is the command line's, each check says whether
 * the chain's side was read live or came from the archive, and nothing that
 * failed or was skipped hides in the number. The network is a recording of
 * the testnet (record.ts), changed where a test needs another answer.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { tokenPins } from "@warrant/chain";

import { factLines, pinnedBuilds } from "../../packages/tools/src/facts.js";
import { REPO_ROOT } from "../src/paths.js";
import { countOf, liveCheck, recordedCheck, verdictOf, type CheckReport } from "../src/live-check.js";
import { mountCheck, type CheckViewOptions } from "../src/live-check-view.js";
import { useDocument } from "../src/dom.js";
import { referenceOptions } from "../src/main.js";
import { readTransfer } from "../src/reader.js";
import { PAGE_PINS } from "../src/recheck.js";
import { RpcError, type Rpc } from "../src/rpc.js";
import { loadArchive } from "../src/snapshot-cli.js";
import { encodeScVal, invokeEnvelope, u32 } from "../src/xdr.js";

import { FakeDocument, FakeElement } from "./fake-dom.js";
import { loadRecording, replay } from "./rpc-fixture.js";

const { file, record } = loadArchive()!.reference;
const snapshot = record!.snapshot!;
const transfer = snapshot.transfers[0]!;
const network = replay(loadRecording("rpc-reference.json"));
const run = (rpc: Rpc, over: Partial<Parameters<typeof liveCheck>[0]> = {}) => liveCheck({ rpc, contract: record!.contract, options: referenceOptions(file), archived: record, pins: PAGE_PINS, ...over });
const items = (r: CheckReport) => r.groups.flatMap((g) => g.items);

/** The testnet once its 7 days have moved past every ledger recorded here. */
const later: Rpc = async (method, params) => {
  if (method === "getHealth") return { status: "healthy", oldestLedger: 6_500_000, latestLedger: 6_620_960, ledgerRetentionWindow: 120_960 };
  if (method === "getTransaction") return { status: "NOT_FOUND" };
  if (method === "getEvents") return { events: [], cursor: "99999999999999999999-0", latestLedger: 6_620_960, oldestLedger: 6_500_000 };
  return network(method, params);
};

test("the checks and their count are those of npm run verify -- --reference, all of them read live while the RPC has the transfer", async () => {
  let last = 0;
  const r = await run(network, { onAnswer: (n) => (last = n) });
  const cli = factLines(snapshot, pinnedBuilds(), tokenPins(REPO_ROOT));
  // The page's archive is of Dec 24, before verify printed the ledger the token was read at: every other line is the same text.
  assert.deepEqual(items(r).map((x) => [x.verdict, x.text]), cli.map((x) => [x.verdict, x.text]));
  const c = countOf(r);
  assert.equal(c.live.made, cli.filter((x) => ["ok", "warn", "fail"].includes(x.verdict)).length);
  assert.equal(c.live.passed, 49);
  assert.deepEqual([c.archive.made, c.skipped.length], [0, 0]);
  assert.equal(verdictOf(r).head, "49 checks against the Stellar testnet, just now: 49 passed.");
  assert.equal(verdictOf(r).tone, "ok");
  assert.deepEqual(verdictOf(r).more, []);
  assert.equal(last, r.answers);
  assert.ok(r.live && r.ledger > snapshot.ledger);
});

test("the live transfer is the archived one, field by field, and is read without the archive", async () => {
  const live = await readTransfer(network, snapshot.token, { txHash: Buffer.from(transfer.event.txHash, "hex"), eventIndex: 0 });
  const { cSpendNew: _c, ...same } = transfer;
  assert.deepEqual(live, same);
  const bare = structuredClone(record!);
  bare.snapshot!.transfers = [];
  const c = countOf(await run(network, { archived: bare }));
  assert.deepEqual([c.live.passed, c.archive.made, c.skipped.length], [49, 0, 0]);
  // With no archive the scan of events starts at the RPC's first ledger, which the recording does not have.
  const start = snapshot.events[0]!.ledger;
  const none = countOf(await run((m, p) => network(m, m === "getEvents" && p?.startLedger === 6_354_873 ? { ...p, startLedger: start } : p), { archived: null }));
  assert.deepEqual([none.live.passed, none.skipped.length], [49, 0], "no archive at all: the testnet alone answers every check");
});

test("a published order's text is the repository's, and the check says so", async () => {
  const told = items(await run(network)).filter((x) => x.repositoryText);
  assert.equal(told.length, 2);
  for (const x of told) assert.match(x.text, /^legal basis: the text published at the notice date/);
});

test("once the RPC forgets the transfer, only the checks that need it are the archive's, and the headline does not count them as live", async () => {
  const r = await run(later);
  const c = countOf(r);
  const kept = items(r).filter((x) => x.from === "archive");
  assert.deepEqual(kept.map((x) => x.text.replace(/^event \S+ /, "")), ["the scope's R_e is the transfer's R_e on chain", "the scope's R_e is the transfer's R_e on chain"]);
  assert.deepEqual([c.live.passed, c.archive.passed, c.skipped.length], [47, 2, 0]);
  const v = verdictOf(r);
  assert.equal(v.head, "47 checks against the Stellar testnet, just now: 47 passed.");
  assert.match(v.more.join(" "), /2 more checks needed a transfer older than the RPC's 7 days, taken from the archive kept in the repository: 2 passed/);
  // Links survive the RPC's window: they are the archived events'.
  assert.equal(items(r).filter((x) => x.tx).length, items(await run(network)).filter((x) => x.tx).length);
});

test("the redistribution is still dated live once its event is gone, from when the entries were last written", async () => {
  const line = items(await run(later)).find((x) => x.text.startsWith("guardians replaced, same key"))!;
  assert.equal(line.verdict, "ok");
  assert.equal(line.from, "live");
  assert.match(line.text, /last written at ledger \d+, before the first redistribution/);
});

test("a transfer neither the RPC nor the archive has is skipped by name, never counted as passed", async () => {
  const bare = structuredClone(record!);
  bare.snapshot!.transfers = [];
  const r = await run(later, { archived: bare });
  const c = countOf(r);
  assert.deepEqual([c.live.made, c.live.passed, c.archive.made, c.skipped.length], [47, 47, 0, 2]);
  const v = verdictOf(r);
  assert.equal(v.tone, "warn");
  assert.match(v.more.join(" "), /2 checks could not be made, so this run is not complete/);
  for (const x of c.skipped) assert.match(x.text, /R_e not checkable here/);
});

test("an archived transfer the RPC should still have, and does not know, is not used", async () => {
  const r = await run(async (m, p) => (m === "getTransaction" ? { status: "NOT_FOUND" } : network(m, p)));
  assert.deepEqual([countOf(r).archive.made, countOf(r).skipped.length], [0, 2]);
});

test("an archived transfer that is not the one the scope names fails, and the failure is named", async () => {
  const forged = structuredClone(record!);
  forged.snapshot!.transfers[0]!.transfer.rE = snapshot.dkg[0]!.dealings[0]!.a0;
  const c = countOf(await run(later, { archived: forged }));
  assert.equal(c.archive.failed.length, 2);
  assert.match(c.archive.failed[0]!.text, /a false scope/);
});

/** The same testnet, with another key in the registry. */
const otherKey: Rpc = async (method, params) => {
  if (method === "simulateTransaction" && params?.transaction === invokeEnvelope(snapshot.registry, "get_key", [u32(snapshot.auditorId)])) {
    return { latestLedger: 1, results: [{ xdr: encodeScVal({ t: "bytes", v: Uint8Array.from(Buffer.from(snapshot.dkg[0]!.dealings[0]!.a0, "hex")) }) }] };
  }
  return network(method, params);
};

test("a fact of the chain that does not check is a failure in the headline, not a smaller count", async () => {
  const r = await run(otherKey);
  const v = verdictOf(r);
  assert.equal(v.tone, "bad");
  assert.equal(v.head, "49 checks against the Stellar testnet, just now: 48 passed, 1 failed.");
  assert.match(countOf(r).live.failed[0]!.text, /is NOT the group key/);
});

test("the recorded result never says live, and gives its own date", () => {
  const r = recordedCheck(record, PAGE_PINS)!;
  const c = countOf(r);
  assert.equal(c.live.made, 0);
  assert.equal(c.archive.passed, 49);
  assert.equal(r.at, snapshot.takenAt);
  assert.doesNotMatch(verdictOf(r).head, /testnet|just now/);
  assert.notEqual(verdictOf(r).tone, "ok");
  assert.equal(recordedCheck(null, PAGE_PINS), null);
});

// ---------------------------------------------------------------- what the visitor sees

function mounted(o: CheckViewOptions): FakeElement {
  const doc = new FakeDocument();
  useDocument(doc as unknown as Document);
  const body = doc.createElement("div");
  doc.body.appendChild(body);
  mountCheck(body as unknown as HTMLElement, o);
  return body;
}
const press = async (body: FakeElement) => {
  body.all().find((e) => e.tagName === "button")!.click();
  await new Promise((r) => setTimeout(r, 0));
  while (/Checking/.test(body.all().find((e) => e.tagName === "button")!.textContent)) await new Promise((r) => setTimeout(r, 5));
};
const recorded = () => recordedCheck(record, PAGE_PINS);

test("before it is pressed the control claims no result; after, the count, the time and every line are there", async () => {
  const body = mounted({ run: (on) => run(network, { onAnswer: on }), recorded });
  assert.doesNotMatch(body.textContent, /passed/);
  await press(body);
  assert.match(body.textContent, /49 checks against the Stellar testnet, just now: 49 passed\./);
  assert.match(body.textContent, /All 49 read live/);
  assert.match(body.textContent, /ledger \d+/);
  assert.equal(body.byClass("check").length, items(await run(network)).length);
  assert.equal(body.byClass("src-live").length, 49);
  assert.equal(body.byClass("src-archive").length, 0);
  assert.match(body.all().find((e) => e.tagName === "button")!.textContent, /Check again/);
});

test("a failed and a skipped check are named next to the count, outside the closed list", async () => {
  const bare = structuredClone(record!);
  bare.snapshot!.transfers = [];
  const failed = mounted({ run: () => run(otherKey), recorded });
  await press(failed);
  const named = failed.byClass("check-named")[0]!.textContent;
  assert.match(named, /failed.*is NOT the group key/);
  const skipped = mounted({ run: () => run(later, { archived: bare }), recorded });
  await press(skipped);
  assert.equal((skipped.byClass("check-named")[0]!.textContent.match(/not checked/g) ?? []).length, 2);
});

test("with no network the control says so and shows the recorded result with its date, never as live", async () => {
  const down: Rpc = async () => {
    throw new RpcError("getLatestLedger: the RPC could not be reached (Failed to fetch)", null, true);
  };
  const body = mounted({ run: () => run(down), recorded });
  await press(body);
  assert.match(body.textContent, /could not be read just now.*Failed to fetch.*Nothing was checked against the network/);
  assert.match(body.textContent, new RegExp(`recorded on 2026-12-24 at ledger ${snapshot.ledger} and is kept in the repository`));
  assert.match(body.textContent, /49 checks, 49 passed/);
  assert.doesNotMatch(body.textContent, /just now: /);
  assert.equal(body.byClass("src-live").length, 0);
  const none = mounted({ run: () => run(down), recorded: () => null });
  await press(none);
  assert.match(none.textContent, /no recorded result/i);
  assert.doesNotMatch(none.textContent, /passed/);
});

test("the transfer used here is the one both reference warrants name", () => {
  for (const w of snapshot.warrants) assert.equal(w.scope!.items[0]!.event.txHash, transfer.event.txHash);
});

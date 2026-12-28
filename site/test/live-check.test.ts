/**
 * "Check it now": the count is the command line's, each check says whether
 * the chain's side was read live or came from the archive, and nothing that
 * failed or was skipped hides in the number. The network is a recording of
 * the testnet (record.ts), changed where a test needs another answer.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { tokenPins } from "@warrant/chain";

import { factLines, pinnedBuilds } from "../../packages/tools/src/facts.js";
import { parseSnapshot } from "../../packages/tools/src/snapshot.js";
import { tally } from "../../packages/tools/src/ui.js";
import { REPO_ROOT } from "../src/paths.js";
import { instanceView } from "../src/model.js";
import { renderCase } from "../src/render.js";
import { NO_ADMIN, RENOUNCED, RUNS } from "../src/runs.js";
import { countOf, demosVerdict, liveCheck, readCheck, recheckOf, recordedCheck, verdictOf, type CheckReport } from "../src/live-check.js";
import { mountCheck, type CheckViewOptions } from "../src/live-check-view.js";
import { useDocument } from "../src/dom.js";
import { referenceOptions } from "../src/main.js";
import { readTransfer } from "../src/reader.js";
import { PAGE_PINS } from "../src/recheck.js";
import { RpcError, type Rpc } from "../src/rpc.js";
import { loadArchive } from "../src/snapshot-cli.js";
import { encodeScVal, invokeEnvelope, sym, u32, type ScVal } from "../src/xdr.js";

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
  // The two lines on the registry's roles end the setup, where the command prints them; the rest are the snapshot's.
  const setup = r.groups[0]!.items;
  assert.deepEqual(setup.slice(-2).map((x) => x.verdict), ["ok", "info"]);
  assert.match(setup.at(-2)!.text, /nobody but the quorum's contract can replace the registry's key of auditor id 21: the registry has no admin/);
  assert.match(setup.at(-1)!.text, /other contracts hold the manager role and cannot replace this key/);
  const rest = items(r).filter((x) => !setup.slice(-2).includes(x));
  assert.deepEqual(rest.map((x) => [x.verdict, x.text]), cli.map((x) => [x.verdict, x.text]));
  const c = countOf(r);
  assert.equal(c.live.made, cli.filter((x) => ["ok", "warn", "fail"].includes(x.verdict)).length + 1);
  assert.equal(c.live.passed, 50);
  assert.deepEqual([c.archive.made, c.skipped.length], [0, 0]);
  assert.equal(verdictOf(r).head, "50 checks against the Stellar testnet, just now: 50 ok, 0 warnings, 0 failed.");
  assert.equal(last, r.answers);
  assert.ok(r.live && r.ledger > snapshot.ledger);
});

test("each part of a checked warrant is verified once for a report, however many lines name a text of the repository", () => {
  const r = structuredClone(loadArchive()!.records["CCYSFRUHWMO5GJ7ADFNJI6FDG4NRHI7WXF7P5SSZVYZYE7B3YU3P5E2Z"]!);
  // Every verification reads the part's proof. The refused parts are left out: they are compared with these byte by byte, which reads it too.
  delete r.snapshot!.refused;
  let read = 0;
  let parts = 0;
  for (const w of r.snapshot!.warrants)
    for (const p of w.checked?.parts.flatMap((d) => d.parts) ?? []) {
      const { proof } = p;
      parts += 1;
      Object.defineProperty(p, "proof", { enumerable: true, get: () => ((read += 1), proof) });
    }
  const report = recordedCheck(r, PAGE_PINS)!;
  assert.deepEqual([parts, read], [16, 16]);
  assert.ok(items(report).some((x) => x.repositoryText), "the order's published text is still marked as the repository's");
});

// ---------------------------------------------------------------- who can still replace the registry's key

const ISSUER = "GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5";
const ask = (fn: string, ...args: ScVal[]) => invokeEnvelope(snapshot.registry, fn, args);
const answer = (v: ScVal) => ({ latestLedger: 1, results: [{ xdr: encodeScVal(v) }] });
/** The testnet with these roles in the registry instead of the recorded ones. */
const roles = (admin: string | null, managers: string[]): Rpc => {
  const told = new Map<string, unknown>([
    [ask("get_admin"), answer(admin ? { t: "address", v: admin } : { t: "void" })],
    [ask("get_role_member_count", sym("manager")), answer(u32(managers.length))],
    ...managers.map((m, i) => [ask("get_role_member", sym("manager"), u32(i)), answer({ t: "address", v: m })] as [string, unknown]),
  ]);
  return async (method, params) => told.get(String(params?.transaction)) ?? network(method, params);
};
const roleLines = (r: CheckReport) => items(r).filter((x) => /replace (the registry's|this) key/.test(x.text)).map((x) => `${x.verdict} ${x.from}`);

test("while the account that set the registry up keeps its roles, the check is a warning in the count, said in plain words", async () => {
  const r = await run(roles(ISSUER, [ISSUER, record!.contract]));
  assert.deepEqual(roleLines(r), ["warn live"]);
  const v = verdictOf(r);
  assert.equal(v.head, "50 checks against the Stellar testnet, just now: 49 ok, 1 warning, 0 failed.");
  assert.equal(v.tone, "ok");
  assert.deepEqual(v.more, ["The warning: the registry's admin, outside the quorum, can still replace the key for future transfers. Transfers already made stay under the guardians' key."]);
  assert.match(countOf(r).live.warned[0]!.text, new RegExp(ISSUER));
});

test("once the admin renounced and no account is a manager, the same check is ok with nothing else changed", async () => {
  const r = await run(roles(null, [record!.contract]));
  assert.deepEqual(roleLines(r), ["ok live"]);
  assert.equal(verdictOf(r).head, "50 checks against the Stellar testnet, just now: 50 ok, 0 warnings, 0 failed.");
  assert.deepEqual(verdictOf(r).more, []);
  // Renouncing the admin alone is not enough: a manager still writes the key.
  const half = verdictOf(await run(roles(null, [ISSUER, record!.contract])));
  assert.match(half.head, /49 ok, 1 warning, 0 failed/);
  assert.match(half.more[0]!, /: a manager of the registry, outside the quorum, can still replace/);
});

const rolesUnread: Rpc = async (m, p) => {
  if (p?.transaction === ask("get_admin")) throw new RpcError("simulateTransaction: the RPC answered HTTP 503", 503, true);
  return network(m, p);
};
test("roles that cannot be read are a check not made, never a clean count", async () => {
  const r = await run(rolesUnread);
  assert.deepEqual([countOf(r).live.made, countOf(r).skipped.length], [49, 1]);
  assert.match(countOf(r).skipped[0]!.text, /who can replace the registry's key was NOT checked: .*HTTP 503/);
  assert.equal(verdictOf(r).tone, "warn");
});

test("the live transfer is the archived one, field by field, and is read without the archive", async () => {
  const live = await readTransfer(network, snapshot.token, { txHash: Buffer.from(transfer.event.txHash, "hex"), eventIndex: 0 });
  const { cSpendNew: _c, ...same } = transfer;
  assert.deepEqual(live, same);
  const bare = structuredClone(record!);
  bare.snapshot!.transfers = [];
  const c = countOf(await run(network, { archived: bare }));
  assert.deepEqual([c.live.passed, c.archive.made, c.skipped.length], [50, 0, 0]);
  // With no archive the scan of events starts at the RPC's first ledger, which the recording does not have.
  const start = snapshot.events[0]!.ledger;
  const none = countOf(await run((m, p) => network(m, m === "getEvents" && typeof p?.startLedger === "number" && p.startLedger < start ? { ...p, startLedger: start } : p), { archived: null }));
  assert.deepEqual([none.live.passed, none.skipped.length], [50, 0], "no archive at all: the testnet alone answers every check");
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
  assert.deepEqual([c.live.passed, c.archive.passed, c.skipped.length], [48, 2, 0]);
  const v = verdictOf(r);
  assert.equal(v.head, "48 checks against the Stellar testnet, just now: 48 ok, 0 warnings, 0 failed.");
  assert.match(v.notes.join("\n"), /^2 more compare the ledger with a transfer from the repository's archive, older than the RPC's 7 days: 2 ok, 0 warnings, 0 failed\.$/m);
  assert.equal(v.tone, "ok", "an event the RPC forgot is not a failure, nor a check not made");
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
  assert.deepEqual([c.live.made, c.live.passed, c.archive.made, c.skipped.length], [48, 48, 0, 2]);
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
  assert.equal(v.head, "50 checks against the Stellar testnet, just now: 49 ok, 0 warnings, 1 failed.");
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
  assert.doesNotMatch(body.textContent, /\d+ ok/);
  await press(body);
  assert.match(body.textContent, /50 checks against the Stellar testnet, just now: 50 ok, 0 warnings, 0 failed\./);
  assert.match(body.textContent, /All 50 read live/);
  // The first screen has the count and the warning; when and where it was read is in the list.
  const every = body.byClass("check-all")[0]!;
  assert.match(every.textContent, /^See every check, one by oneAll 50 read live from the testnet at ledger \d+/);
  assert.doesNotMatch(body.textContent.replace(every.textContent, ""), /ledger \d+|read live/);
  assert.match(body.textContent, /ledger \d+/);
  assert.equal(body.byClass("check").length, items(await run(network)).length);
  assert.equal(body.byClass("src-live").length, 50);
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
  assert.match(body.textContent, new RegExp(`recorded on 2026-12-28 at ledger ${snapshot.ledger} and is kept in the repository`));
  assert.match(body.textContent, /49 checks, 49 ok, 0 warnings, 0 failed\./);
  assert.doesNotMatch(body.textContent, /just now: /);
  assert.equal(body.byClass("src-live").length, 0);
  const none = mounted({ run: () => run(down), recorded: () => null });
  await press(none);
  assert.match(none.textContent, /no recorded result/i);
  assert.doesNotMatch(none.textContent, /\d+ ok/);
});

test("the transfer used here is the one both reference warrants name", () => {
  for (const w of snapshot.warrants) assert.equal(w.scope!.items[0]!.event.txHash, transfer.event.txHash);
});

// ---------------------------------------------------------------- the instance whose registry has no admin

const noAdmin = loadArchive()!.records[NO_ADMIN]!;
/** That instance as a live read would give it, with these lines on its registry. */
const asRead = (access: Parameters<typeof readCheck>[4]) => readCheck(noAdmin, noAdmin, new Set(), PAGE_PINS, access)!;
const closed = { verdict: "ok" as const, text: "nobody but the quorum's contract can replace the registry's key of auditor id 0: the registry has no admin" };

test("the archive's record of that instance gives the counts of the repository's snapshot, and says who holds the registry is not in it", () => {
  const theirs = tally(factLines(parseSnapshot(readFileSync(join(REPO_ROOT, "reference/no-admin-snapshot.json"), "utf8")), pinnedBuilds()));
  const r = recordedCheck(noAdmin, PAGE_PINS)!;
  const c = countOf(r);
  assert.deepEqual([c.archive.passed, c.archive.warned.length, c.archive.failed.length, c.skipped.length], [theirs.ok, theirs.warn, theirs.fail, theirs.unchecked]);
  assert.ok(items(r).every((x) => !/^nobody but the quorum's contract/.test(x.text)));
  assert.ok(items(r).some((x) => /not in the archive: only a live read says/.test(x.text)));
});

test("the first screen says no account can replace the key, and links the renunciation, only when this run read it from the registry", async () => {
  const drawn = async (o: Partial<CheckViewOptions>) => {
    const body = mounted({ run: () => run(network), recorded, ...o });
    await press(body);
    return { said: body.byClass("check-key"), text: body.textContent };
  };
  const { said } = await drawn({});
  assert.deepEqual(said.map((x) => x.textContent), ["No account can replace the guardians' key, only the quorum's contract. The author's account gave up its last role over it on Dec 28."]);
  assert.equal(said[0]!.all().find((x) => x.tagName === "a")!.getAttribute("href"), `https://stellar.expert/explorer/testnet/tx/${RENOUNCED.hash}`);
  // Not when an account still can, not when the roles were not read, not on the recorded state.
  const warned = await drawn({ run: () => run(roles(ISSUER, [ISSUER, record!.contract])) });
  assert.equal(warned.said.length, 0);
  assert.match(warned.text, /The warning: the registry's admin, outside the quorum, can still replace/);
  assert.equal((await drawn({ run: () => run(rolesUnread) })).said.length, 0);
  assert.equal((await drawn({ run: async () => { throw new Error("no network"); } })).said.length, 0);
});

test("the renunciation the page links is the one in the repository's evidence, on the reference instance's own registry", () => {
  const e = JSON.parse(readFileSync(join(REPO_ROOT, "contracts/warrant/evidence/testnet-reference-renounce-dec28.json"), "utf8"));
  assert.deepEqual([e.contract, e.registry, e.account], [record!.contract, snapshot.registry, ISSUER]);
  const last = e.transactions.at(-1);
  assert.deepEqual([last.hash, last.function, last.result, last.closedAt.slice(0, 10)], [RENOUNCED.hash, "renounce_admin", "SUCCESS", "2026-12-28"]);
  assert.equal(RENOUNCED.day, "Dec 28");
});

test("its case file shows verify's line on the registry when a live read gave it, and nothing in its place otherwise", () => {
  useDocument(new FakeDocument() as unknown as Document);
  const run = RUNS.find((r) => r.contract === NO_ADMIN)!;
  const draw = (report: CheckReport | null) => (renderCase({ contract: NO_ADMIN, role: "demo", run, archived: noAdmin, live: null, liveError: null, comparison: null, view: instanceView(noAdmin, { pins: [...PAGE_PINS] }), sources: new Map(), report, recheck: null, recheckTransfersFromArchive: false, recheckRunning: false }, null) as unknown as FakeElement).byClass("registry-closed").map((x) => x.textContent);
  assert.deepEqual(draw(asRead([closed])), [`Registry, read live N${closed.text.slice(1)}.`]);
  assert.deepEqual(draw(asRead([{ ...closed, verdict: "unchecked" }])), []);
  assert.deepEqual(draw(recordedCheck(noAdmin, PAGE_PINS)), []);
});

/** The line and the stamp of the checks in that instance's case file, for a report. */
function checkedLine(report: CheckReport): { text: string; ok: number; warn: number } {
  useDocument(new FakeDocument() as unknown as Document);
  const run = RUNS.find((r) => r.contract === NO_ADMIN)!;
  const file = renderCase({ contract: NO_ADMIN, role: "demo", run, archived: noAdmin, live: null, liveError: null, comparison: null, view: instanceView(noAdmin, { pins: [...PAGE_PINS] }), sources: new Map(), report, recheck: recheckOf(report), recheckTransfersFromArchive: false, recheckRunning: false }, null) as unknown as FakeElement;
  const summary = file.byClass("recheck")[0]!.all().find((x) => x.tagName === "summary")!;
  return { text: summary.textContent, ok: summary.byClass("tag-ok").length, warn: summary.byClass("tag-warn").length };
}
/** The live read of `noAdmin`, this many ledgers after its record; the page does not ask Horizon. */
const readLater = (ledgers: number, access: Parameters<typeof readCheck>[4]) => {
  const { refused, ...s } = noAdmin.snapshot!;
  const live = { ...noAdmin, snapshot: { ...s, ledger: s.ledger + ledgers } };
  return readCheck({ ...live, snapshot: { ...live.snapshot, refused: refused! } }, live, new Set(), PAGE_PINS, access)!;
};

test("a check the page never makes does not turn the stamp amber: it is counted apart and named", () => {
  const report = readLater(5_000, [closed]);
  assert.equal(countOf(report).skipped.length, 1);
  const { text, ok, warn } = checkedLine(report);
  assert.deepEqual([ok, warn], [1, 0]);
  assert.match(text, /^Rechecked here In your browser, the checks of npm run verify: 27 ok, 0 warning\(s\) \(.*\), 0 failed, in \d+ ms\. 1 check this page does not make: parts refused after this record; npm run verify asks Horizon for them\.$/);
  assert.doesNotMatch(text, /could not read/);
  // The summary at the top still counts it.
  assert.equal(demosVerdict([{ name: "x", contract: NO_ADMIN, report }], 1, true).notes[0], "Not in the count above: 1 check not made: newer refusals need npm run verify.");
});

test("what the page tried to read and could not keeps the amber stamp, also next to a check it never makes", () => {
  const failed = { verdict: "unchecked" as const, text: "who can replace the registry's key was NOT checked: no answer from the testnet in 10 s" };
  const alone = checkedLine(readLater(0, [failed]));
  assert.deepEqual([alone.ok, alone.warn], [0, 1]);
  assert.match(alone.text, /^Not fully checked .*26 ok, .*, 0 failed, 1 not checked \(data the page could not read: each line says why\), in \d+ ms\.$/);
  const both = checkedLine(readLater(5_000, [failed]));
  assert.deepEqual([both.ok, both.warn], [0, 1]);
  assert.match(both.text, /^Not fully checked .*1 not checked \(data the page could not read.* 1 check this page does not make: parts refused after this record/);
});

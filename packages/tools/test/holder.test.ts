/**
 * npm run holder (src/holder-cli.ts, src/holder.ts): an account holder asks
 * whether a warrant named a transfer of theirs. What it answers from a
 * revealed scope, what it refuses to answer for a sealed one, and that it
 * works from recorded data with no network.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { holderLines, holderLookup, sealedSentences, type HolderAnswer } from "../src/holder.js";
import { parseHolderArgs, runHolder, type HolderDeps } from "../src/holder-cli.js";
import { REPO_ROOT } from "../src/infra.js";
import { parseSnapshot, type Snapshot } from "../src/snapshot.js";
import { scenario } from "./helpers.js";

const DEMO = join(REPO_ROOT, "fixtures/demo/snapshot.json");
const demo = (): Snapshot => parseSnapshot(readFileSync(DEMO, "utf8"), DEMO);

// The recorded demo of Dec 20: warrant 1 names transfer 1, Alice to Bob. Carol sends transfer 3, which no warrant names.
const ALICE = "GBGZ2IKY2IDUDU3MWCJVVDNDLHZWVW7W73C4GJ5IMN4NSWJ3QOAGI2BJ";
const BOB = "GC5YID7OCM4PR7IGRW2VJB7CN7XLHSS6WCUBJQYMDVVBU7CE7D64MG5J";
const CAROL = "GBRHLT36I2FCNBQBACBEQTMSTLMCQWY5OCZU7WYX4OBB5AI4H3CNNNXC";
// The reference instance (reference/testnet.json): its two warrants name one transfer, from this account.
const REF_SENDER = "GCB23JZCDGRFC7RWKOCIEAIZCGNI2DXE24S7PCAGF7LWDGUDSETMWKYB";

const noNetwork: HolderDeps["reader"] = () => {
  throw new Error("no network in this test");
};

function deps(out: string[], extra: Partial<HolderDeps> = {}): HolderDeps {
  return { out: (l) => out.push(l), root: REPO_ROOT, env: {}, reader: noNetwork, sleep: async () => undefined, ...extra };
}

test("a revealed scope that names a transfer of the account: the warrant, its dates, who approved and delivered, LATE and the violation", () => {
  const a = holderLookup(demo(), ALICE);
  assert.equal(a.named.length, 1);
  const w = a.named[0]!;
  assert.equal(w.id, 1);
  assert.equal(w.state, "Published");
  assert.equal(w.authorityLabel, "Example Court (testnet fiction)");
  assert.deepEqual(w.transfers.map((t) => t.role), ["sender"]);
  assert.equal(w.transfers[0]!.to, BOB);
  assert.deepEqual(w.approvals.map((g) => g.index), [2, 1]);
  assert.deepEqual(w.delivered.map((g) => g.index), [1, 2]);
  assert.equal(w.revealedAt, 1797783236);
  assert.equal(w.lateFlaggedAt, 1797783231);
  assert.deepEqual(w.violations.map((v) => [v.guardian, v.kind]), [[2, "WrongPoint"]]);
  assert.deepEqual([a.sealed, a.unread, a.notNamed], [[], [], []]);

  const text = holderLines(a).join("\n");
  assert.match(text, /1 warrant names a transfer of this account: warrant 1/);
  assert.match(text, /this account is the sender; the receiver is GC5YID7O/);
  assert.match(text, /approved\s+guardians 2 \(demo guardian 2\) and 1 \(demo guardian 1\)/);
  assert.match(text, /delivered\s+guardians 1 \(demo guardian 1\) and 2 \(demo guardian 2\); two deliveries are enough/);
  assert.match(text, /LATE recorded on 2026-12-20 \d\d:\d\d:\d\d UTC/);
  assert.match(text, /WrongPoint by guardian 2/);

  assert.deepEqual(holderLookup(demo(), BOB).named[0]!.transfers.map((t) => t.role), ["receiver"]);
});

test("an account that no revealed scope names gets a plain no, and only for the scopes that were read", () => {
  const a = holderLookup(demo(), CAROL);
  assert.deepEqual([a.named.length, a.notNamed], [0, [1]]);
  const text = holderLines(a).join("\n");
  assert.match(text, /No warrant with a revealed scope names a transfer of this account/);
  assert.match(text, /1 revealed scope was read in full/);
  assert.doesNotMatch(text, /cannot tell/);
});

test("LATE says the scope was not revealed, and that the parts of a checked warrant were public all along", () => {
  assert.match(holderLines(holderLookup(demo(), ALICE)).join("\n"), /LATE recorded on .* UTC: the scope was not revealed by the notice date plus its grace$/m);
  const s = parseSnapshot(readFileSync(join(REPO_ROOT, "reference/checked-snapshot.json"), "utf8"));
  for (const w of s.warrants) w.warrant.lateFlaggedAt = w.warrant.noticeAt + 11;
  const [w1, w2] = holderLines(holderLookup(s, s.transfers[0]!.transfer.from)).join("\n").split("Warrant 2:");
  assert.match(w1!, /LATE recorded on .*not revealed by the notice date plus its grace; the guardians' parts had been public since they were posted/);
  assert.match(w2!, /not revealed by the notice date plus its grace$/m, "no part was given");
  assert.doesNotMatch(`${w1}${w2}`, /nothing was published/);
});

test("a false blinded point is the authority's violation: the holder sees it, recorded or not yet", async () => {
  const s = parseSnapshot(readFileSync(join(REPO_ROOT, "reference/checked-snapshot.json"), "utf8"));
  const alice = s.transfers[0]!.transfer.from;
  const w2 = (a: ReturnType<typeof holderLookup>) => holderLines(a).join("\n").split("Warrant 2:")[1]!;
  assert.match(w2(holderLookup(s, alice)), /violations by the authority: blinded point 0 stands for something its revealed scope does not name; recorded by the contract on .*no guardian gave a part for it/);
  s.warrants[1]!.checked!.faults = [];
  assert.match(w2(holderLookup(s, alice)), /by the authority: blinded point 0 .*has not been asked to record it yet/);
  assert.match(holderLines(holderLookup(s, alice)).join("\n").split("Warrant 2:")[0]!, /violations none recorded/);
});

test("a sealed scope is reported apart: the lookup cannot tell, whoever asks", () => {
  const s = demo();
  const w = s.warrants[0]!;
  const second = structuredClone(w);
  second.id = 2;
  for (const x of [w, second]) {
    x.scope = null;
    x.warrant.revealedAt = null;
    x.status.state = "Delivered";
  }
  s.warrants.push(second);
  s.ledgerTime = w.warrant.noticeAt - 10;
  for (const who of [ALICE, CAROL]) {
    const a = holderLookup(s, who);
    assert.equal(a.named.length, 0);
    assert.deepEqual(a.sealed.map((x) => [x.id, x.why]), [[1, "before-notice"], [2, "before-notice"]]);
    const text = holderLines(a).join("\n");
    assert.match(text, /2 warrants are still sealed until their notice date; this lookup cannot tell whether they name this account/);
    assert.doesNotMatch(text, /No warrant with a revealed scope names/);
    assert.match(text, /no scope has been revealed/i);
  }

  // Past the notice date and still not revealed, refused, expired: each said as it is, none read as a no.
  s.ledgerTime = w.warrant.noticeAt + 500;
  second.status.state = "Rejected";
  const b = holderLookup(s, ALICE);
  assert.deepEqual(b.sealed.map((x) => x.why), ["after-notice", "refused"]);
  const text = holderLines(b).join("\n");
  assert.match(text, /1 warrant is past its notice date and its scope has not been revealed; this lookup cannot tell whether it names this account/);
  assert.match(text, /1 warrant was refused and its scope was not revealed; this lookup cannot tell whether it named this account/);
});

test("a revealed scope whose transfer was not read is not a no either", () => {
  const s = demo();
  s.transfers = [];
  const a = holderLookup(s, ALICE);
  assert.deepEqual([a.named.length, a.notNamed, a.unread.map((u) => [u.id, u.items, u.missing.length])], [0, [], [[1, 1, 1]]]);
  assert.match(holderLines(a).join("\n"), /No revealed scope could be read in full/);
  assert.match(holderLines(a).join("\n"), /warrant 1: its scope is revealed, but the transfer it names could not be read; this lookup cannot tell whether it involves this account/);
});

test("a transfer whose R_e is not the one the scope committed to is flagged, not passed over", () => {
  const s = demo();
  s.warrants[0]!.scope!.items[0]!.rE = "00".repeat(64);
  const a = holderLookup(s, ALICE);
  assert.equal(a.named[0]!.transfers[0]!.rEMatches, false);
  assert.match(holderLines(a).join("\n"), /R_e in the scope is not this transfer's/);
});

test("arguments: one account, one instance, unknown options refused", () => {
  assert.deepEqual(parseHolderArgs([ALICE, "--reference", "--json"]), { account: ALICE, reference: true, recorded: false, json: true });
  assert.equal(parseHolderArgs([ALICE.toLowerCase()]).account, ALICE);
  assert.equal(parseHolderArgs(["--snapshot", "s.json", ALICE]).snapshot, "s.json");
  assert.throws(() => parseHolderArgs([]), /needs an account/);
  assert.throws(() => parseHolderArgs(["GABC"]), /not a Stellar account/);
  assert.throws(() => parseHolderArgs([ALICE, BOB]), /one account/);
  assert.throws(() => parseHolderArgs([ALICE, "--nope"]), /unknown option/);
  assert.throws(() => parseHolderArgs([ALICE, "--reference", "--snapshot", "s.json"]), /give one instance/);
  assert.throws(() => parseHolderArgs([ALICE, "--recorded", "--snapshot", "s.json"]), /--recorded/);
});

test("--snapshot answers from a recorded snapshot with no network", async () => {
  const out: string[] = [];
  const code = await runHolder(parseHolderArgs([ALICE, "--snapshot", DEMO]), deps(out));
  const text = out.join("\n");
  assert.equal(code, 0, text);
  assert.match(text, /recorded snapshot, no network/);
  assert.match(text, /Warrant 1: Published/);
  assert.match(text, /worth what that file is worth/);
});

test("--reference --recorded answers for the reference instance from the archive in the repository, with no network", async () => {
  const out: string[] = [];
  const code = await runHolder(parseHolderArgs([REF_SENDER, "--reference", "--recorded"]), deps(out));
  const text = out.join("\n");
  assert.equal(code, 0, text);
  assert.match(text, /as recorded at ledger \d+ \(2026-12-\d\dT[\d:.]+Z\) in site\/data\/archive\.js/);
  assert.match(text, /2 warrants name a transfer of this account: warrants 1 and 2/);
  // Warrant 1 was approved before guardian 1 was replaced: the seat is named by the address that held it then.
  assert.match(text, /approved\s+guardians 1 \(GAZIZC[A-Z0-9.]+\) and 3 \(Arthur\)/);
  assert.match(text, /approved\s+guardians 1 \(Sec\.Esp\) and 2 \(kristen\)/);
  assert.match(text, /a warrant opened after that ledger is not in this answer/);

  const json: string[] = [];
  assert.equal(await runHolder(parseHolderArgs([REF_SENDER, "--reference", "--recorded", "--json"]), deps(json)), 0);
  const parsed = JSON.parse(json.join("\n")) as { source: string; answer: HolderAnswer };
  assert.equal(parsed.source, "recorded");
  assert.deepEqual(parsed.answer.named.map((w) => w.id), [1, 2]);
});

test("when the network cannot be read, the answer comes from the record and says so", async () => {
  const out: string[] = [];
  const code = await runHolder(parseHolderArgs([REF_SENDER, "--reference"]), deps(out));
  const text = out.join("\n");
  assert.equal(code, 0, text);
  assert.match(text, /the testnet could not be read \(no network in this test\)/);
  assert.match(text, /in site\/data\/archive\.js/);
  assert.match(text, /2 warrants name a transfer of this account/);
});

test("live: before the notice date the scope is sealed and the lookup says it cannot tell", async () => {
  const sc = await scenario();
  const out: string[] = [];
  const code = await runHolder(parseHolderArgs([ALICE, "--contract", sc.info.contract, "--token", sc.info.token]), deps(out, { reader: () => ({ reader: sc.reader, info: sc.info }) }));
  const text = out.join("\n");
  assert.equal(code, 0, text);
  assert.match(text, /1 warrant is still sealed until its notice date; this lookup cannot tell whether it names this account/);
  assert.doesNotMatch(text, /No warrant with a revealed scope names/);
});

test("an instance with no record and no network is an error, not an empty answer", async () => {
  const sc = await scenario();
  const out: string[] = [];
  const code = await runHolder(parseHolderArgs([ALICE, "--contract", sc.info.contract]), deps(out));
  assert.equal(code, 1, out.join("\n"));
  assert.match(out.join("\n"), /site\/data\/archive\.js holds no record of/);
});

test("each kind of sealed scope has its own sentence, and none of them is a no", () => {
  for (const [why, words] of [["before-notice", /until its notice date/], ["after-notice", /past its notice date/], ["refused", /was refused/], ["expired", /expired without approval/]] as const) {
    const out = sealedSentences([{ why }]);
    assert.equal(out.length, 1);
    assert.match(out[0]!, words);
  }
});

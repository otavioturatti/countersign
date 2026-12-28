/**
 * The parts of a checked warrant the contract refused. The refusal writes
 * nothing to the contract, and the bytes stay in a failed transaction of the
 * guardian's account: these tests hold what the reader takes from Horizon,
 * what verify and the holder say of it, and what the authority gets from it.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { Account, Contract, Keypair, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { instanceCtx, lagrangeAtZero, makePart, mul, networkId, openPart, pointFromBytes, pointHex, toHex, type CheckedPart } from "@warrant/core";
import { TESTNET, addrVal, bytesVal, u32Val } from "@warrant/chain";

import { scopeFromTransfers } from "../../cli/src/authority-core.js";
import { approveAndDeliver } from "../../guardian/src/guardian.js";
import { loadShare } from "../../guardian/src/secrets.js";
import { setupChecks, warrantChecks, type CheckLine } from "../src/checks.js";
import { collect } from "../src/collect.js";
import { wrongPart } from "../src/demo/rogue.js";
import { holderLines, holderLookup } from "../src/holder.js";
import { parseHolderArgs, runHolder } from "../src/holder-cli.js";
import { recordedTransactions } from "../src/history.js";
import { REPO_ROOT } from "../src/infra.js";
import { readRefusedParts, type HorizonGet } from "../src/refused.js";
import { parseSnapshot, type RefusedPartJson, type RefusedReadJson, type Snapshot } from "../src/snapshot.js";
import { checkLine } from "../src/ui.js";
import { runVerify } from "../src/verify.js";
import { TOKEN_PINS, passNotice, quorumOnly, scenario, type Scenario } from "./helpers.js";

const CONTRACT = "CC7W7T7SK2BCPSHUEXR57XHRMWQCTNNRNJ5QFZNVBO3NTPNGV77G3IZE";
const OTHER = "CCYSFRUHWMO5GJ7ADFNJI6FDG4NRHI7WXF7P5SSZVYZYE7B3YU3P5E2Z";
const has = (l: CheckLine[], v: CheckLine["verdict"], re: RegExp) => l.some((x) => x.verdict === v && re.test(x.text));
const warned = (l: CheckLine[]) => l.filter((x) => x.verdict === "warn").map((x) => x.text);

// ---------------------------------------------------------------- the reader

const bytes = (n: number, v: number) => new Uint8Array(n).fill(v);
let sequence = 0;
function record(from: Keypair, o: { contract?: string; fn?: string; slot?: number; ledger: number; successful?: boolean; bump?: Keypair; args?: xdr.ScVal[]; signer?: Keypair }) {
  const args = o.args ?? [u32Val(1), addrVal(from.publicKey()), u32Val(o.slot ?? 0), bytesVal(bytes(64, 1)), bytesVal(bytes(64, 2)), bytesVal(bytes(80, 3))];
  const inner = new TransactionBuilder(new Account(from.publicKey(), String((sequence += 1))), { fee: "100", networkPassphrase: TESTNET.passphrase })
    .addOperation(new Contract(o.contract ?? CONTRACT).call(o.fn ?? "deliver_item", ...args))
    .setTimeout(0)
    .build();
  inner.sign(o.signer ?? from);
  const tx = o.bump ? TransactionBuilder.buildFeeBumpTransaction(o.bump, "1000", inner, TESTNET.passphrase) : inner;
  if (o.bump) tx.sign(o.bump);
  return { hash: tx.hash().toString("hex"), ledger: o.ledger, created_at: "2026-12-27T23:37:45Z", successful: o.successful ?? false, envelope_xdr: tx.toXDR(), paging_token: String(o.ledger * 4096 + sequence) };
}

type Rec = ReturnType<typeof record>;
/** Horizon as this reader asks it: its root, and an account's transactions, the newest first, `page` at a time. */
function horizon(lists: Record<string, Rec[]>, page = 200, root = { history_elder_ledger: 128, history_latest_ledger: 5_000 }) {
  const asked: string[] = [];
  const get: HorizonGet = async (path) => {
    asked.push(path);
    if (path === "/") return root;
    const m = /^\/accounts\/(G[A-Z0-9]+)\/transactions\?(.*)$/.exec(path)!;
    const q = new URLSearchParams(m[2]);
    assert.deepEqual([q.get("include_failed"), q.get("order")], ["true", "desc"]);
    if (!(m[1]! in lists)) return null;
    const all = [...lists[m[1]!]!].reverse();
    const from = q.get("cursor") === null ? 0 : all.findIndex((r) => r.paging_token === q.get("cursor")) + 1;
    return { _embedded: { records: all.slice(from, from + page) } };
  };
  return { get, asked };
}

test("the failed deliver_item calls of the guardians' accounts are found on Horizon, and nothing else", async () => {
  const [g1, g2, payer] = [Keypair.random(), Keypair.random(), Keypair.random()];
  const mine = [
    record(g2, { ledger: 900 }), // before the instance
    record(g2, { ledger: 1_001, fn: "approve", args: [u32Val(1)] }),
    record(g2, { ledger: 1_002, contract: OTHER }),
    record(g2, { ledger: 1_003, slot: 7, successful: true }),
    record(g2, { ledger: 1_004, slot: 6 }),
    record(g2, { ledger: 1_005, slot: 5, bump: payer }),
    record(g2, { ledger: 1_006, args: [u32Val(1)] }),
  ];
  const h = horizon({ [g2.publicKey()]: mine, [g1.publicKey()]: [record(g1, { ledger: 1_001, fn: "approve", args: [u32Val(1)] })] }, 2);
  const r = await readRefusedParts({ contract: CONTRACT, accounts: [g1.publicKey(), g2.publicKey()], fromLedger: 1_000 }, h.get);
  assert.deepEqual([r.fromLedger, r.toLedger, r.oldestLedger], [1_000, 5_000, 128]);
  assert.deepEqual(r.parts.map((p) => [p.tx, p.ledger, p.account, p.caller, p.warrant, p.slot, p.signed]), [
    [mine[4]!.hash, 1_004, g2.publicKey(), g2.publicKey(), 1, 6, true],
    [mine[5]!.hash, 1_005, g2.publicKey(), g2.publicKey(), 1, 5, true],
    [mine[6]!.hash, 1_006, g2.publicKey(), null, 1, null, true],
  ]);
  assert.deepEqual([r.parts[0]!.u, r.parts[0]!.v, r.parts[0]!.proof].map((x) => x.length), [128, 128, 160]);
});

test("Horizon's word is held against the envelope: another hash stops the reading, a signature that is not the account's is said", async () => {
  const g = Keypair.random();
  const good = record(g, { ledger: 1_001 });
  const read = (r: Rec) => readRefusedParts({ contract: CONTRACT, accounts: [g.publicKey()], fromLedger: 1_000 }, horizon({ [g.publicKey()]: [r] }).get);
  await assert.rejects(read({ ...good, hash: "ab".repeat(32) }), /does not hash to it/);
  assert.equal((await read(record(g, { ledger: 1_001, signer: Keypair.random() }))).parts[0]!.signed, false);
});

test("a guardian's account Horizon does not know, or lists nothing for, is a reading that failed, at any page", async () => {
  const g = Keypair.random();
  const q = { contract: CONTRACT, accounts: [g.publicKey()], fromLedger: 1_000 };
  await assert.rejects(readRefusedParts(q, horizon({}).get), /HTTP 404/);
  await assert.rejects(readRefusedParts(q, horizon({ [g.publicKey()]: [] }).get), /is empty/);
  const h = horizon({ [g.publicKey()]: [record(g, { ledger: 1_001 }), record(g, { ledger: 1_002 }), record(g, { ledger: 1_003 })] }, 2);
  assert.equal((await readRefusedParts(q, h.get)).parts.length, 3, "an empty page after a full one is the end of the list");
  await assert.rejects(readRefusedParts(q, async (path) => (path.includes("cursor=") ? null : h.get(path))), /HTTP 404/);
  // What verify then says is a SKIP, not a clean list.
  const { sc } = await delivered();
  const s = await collect({ ...sc.reader, refusedParts: (accounts) => readRefusedParts({ contract: CONTRACT, accounts }, horizon({}).get) }, sc.info, { readTxs: false });
  const lines = warrantChecks(s, sc.id, TOKEN_PINS);
  assert.ok(has(lines, "unchecked", /refused parts were NOT looked for.*HTTP 404/));
  assert.ok(!lines.some((l) => /Horizon lists/.test(l.text)));
});

test("what Horizon no longer has is part of the answer: the reading starts at its oldest ledger", async () => {
  const r = await readRefusedParts({ contract: CONTRACT, accounts: [], fromLedger: 1_000 }, horizon({}, 200, { history_elder_ledger: 3_000, history_latest_ledger: 5_000 }).get);
  assert.equal(r.fromLedger, 3_000);
});

// ---------------------------------------------------------------- what is said

const instanceOf = (sc: Scenario) => instanceCtx(networkId(TESTNET.passphrase), sc.chain.contractId);
const shareOf = (sc: Scenario, g: number) => loadShare(sc.ctxs[g - 1]!.home, sc.chain.contractId)!.share;
const silent = { waitSeconds: 0, emit: () => undefined, recordFromReading: true };

/** Closed long after any delivery of the test's chain, and long before. */
const AFTER = { closedAt: "2100-01-01T00:00:00Z" };
const BEFORE = { closedAt: "2000-01-01T00:00:00Z" };

/** A part as a failed transaction of guardian `g`'s account carries it. */
const sent = (sc: Scenario, g: number, slot: number, p: CheckedPart, tx: string, over: Partial<RefusedPartJson> = {}): RefusedPartJson => {
  const account = sc.ctxs[g - 1]!.identity.address;
  return { tx: tx.repeat(32), ledger: 50, closedAt: "2026-12-27T23:37:45Z", account, caller: account, warrant: sc.id, slot, u: toHex(p.u), v: toHex(p.v), proof: toHex(p.proof), signed: true, ...over };
};
const readingOf = (parts: RefusedPartJson[], over: Partial<RefusedReadJson> = {}): RefusedReadJson => ({ fromLedger: 1, toLedger: 60, oldestLedger: 1, parts, ...over });

async function delivered(): Promise<{ sc: Scenario; smuggled: CheckedPart; right: (g: number, slot: number) => Promise<CheckedPart> }> {
  const sc = await scenario({ checked: true });
  for (const g of [2, 1, 2]) await approveAndDeliver(sc.ctxs[g - 1]!, sc.id, silent);
  const A = (await sc.chain.authority(sc.auth.address))!.key;
  const smuggled = wrongPart({ index: 2, share: shareOf(sc, 2), authorityKey: pointFromBytes(A), instanceBytes: instanceOf(sc), warrant: sc.id, smuggle: sc.t2 }, 0);
  const points = (await sc.chain.blindedPoints(sc.id))!;
  return { sc, smuggled, right: async (g, slot) => makePart(g, shareOf(sc, g), points[slot]!, A, instanceOf(sc), sc.id, slot) };
}

test("the authority reads a refused part, which alone opens nothing; the parts of two guardians for that transfer open it", async () => {
  const { sc, smuggled } = await delivered();
  const partial = (p: CheckedPart) => pointFromBytes(p.v).subtract(mul(sc.auth.a, pointFromBytes(p.u)));
  const R = sc.t2.transfer.rE;
  const D2 = partial(smuggled);
  assert.equal(pointHex(D2), pointHex(mul(shareOf(sc, 2), R)), "guardian 2's partial of the transfer the warrant does not name, in the authority's hands");
  // The secret of the transfer is k·R_e: guardians 1 and 3 give it without guardian 2.
  const combine = (gs: number[], of: (g: number) => typeof R) => gs.map((g) => mul(lagrangeAtZero(gs).get(g)!, of(g))).reduce((a, b) => a.add(b));
  const secret = combine([1, 3], (g) => mul(shareOf(sc, g), R));
  assert.notEqual(pointHex(D2), pointHex(secret));
  const A = (await sc.chain.authority(sc.auth.address))!.key;
  const D1 = partial(wrongPart({ index: 1, share: shareOf(sc, 1), authorityKey: pointFromBytes(A), instanceBytes: instanceOf(sc), warrant: sc.id, smuggle: sc.t2 }, 0));
  assert.equal(pointHex(combine([1, 2], (g) => (g === 1 ? D1 : D2))), pointHex(secret), "two refused parts are enough");
});

test("one part refused and one accepted, of two guardians for the same slot, open the transfer there", async () => {
  const sc = await scenario({ checked: true });
  const slot = 0;
  const A = (await sc.chain.authority(sc.auth.address))!.key;
  const points = (await sc.chain.blindedPoints(sc.id))!;
  // Guardian 3 sends the right part with no vote: the contract refuses it and keeps nothing.
  const refused = makePart(3, shareOf(sc, 3), points[slot]!, A, instanceOf(sc), sc.id, slot);
  await assert.rejects(sc.chain.deliverItem(sc.ctxs[2]!.identity.keypair, sc.id, slot, refused));
  for (const g of [2, 1, 2]) await approveAndDeliver(sc.ctxs[g - 1]!, sc.id, silent);
  assert.equal(await sc.chain.checkedDelivery(sc.id, 3), null);
  const held = (await sc.chain.checkedDelivery(sc.id, 2))!.parts.find((p) => p.slot === slot)!;
  const partial = (p: { u: Uint8Array; v: Uint8Array }) => pointFromBytes(p.v).subtract(mul(sc.auth.a, pointFromBytes(p.u)));
  const l = lagrangeAtZero([2, 3]);
  const opened = mul(l.get(2)!, partial(held)).add(mul(l.get(3)!, partial(refused)));
  const both = lagrangeAtZero([1, 2]);
  const B = pointFromBytes(points[slot]!);
  assert.equal(pointHex(opened), pointHex(mul(both.get(1)!, mul(shareOf(sc, 1), B)).add(mul(both.get(2)!, mul(shareOf(sc, 2), B)))), "k times the blinded point, as two accepted parts give it");
});

test("verify names each refused part: the guardian, the warrant, the slot, the transaction, and what it leaves behind", async () => {
  const { sc, smuggled, right } = await delivered();
  const unvoted = await right(3, 0);
  const again = await right(2, 3);
  const parts = [sent(sc, 2, 0, smuggled, "aa"), sent(sc, 3, 0, unvoted, "bb"), sent(sc, 2, 3, again, "cc", AFTER), sent(sc, 2, 0, smuggled, "dd", { warrant: 9 })];
  let asked: unknown;
  const snap = await collect({ ...sc.reader, refusedParts: async (accounts, from) => ((asked = [accounts, from]), readingOf(parts)) }, { ...sc.info, deployedLedger: 1 }, { readTxs: false });
  assert.deepEqual(asked, [sc.ctxs.map((c) => c.identity.address), 1]);
  const lines = warrantChecks(snap, sc.id, TOKEN_PINS);
  assert.equal(warned(lines).length, 2, warned(lines).join("\n"));
  const wrong = lines.find((l) => l.tx === "aa".repeat(32))!;
  assert.match(wrong.text, /^REFUSED PART: guardian 2, warrant 1, slot 0: .*does not verify against the warrant's blinded point.*the contract kept nothing and suspended nobody.*failed transaction signed by the guardian's account.*the authority can decrypt them.*opens nothing by itself.*two guardians/);
  const early = lines.find((l) => l.tx === "bb".repeat(32))!;
  assert.match(early.text, /^REFUSED PART: guardian 3, warrant 1, slot 0: .*is the right one.*the contract kept nothing.*the authority can decrypt it.*with another guardian's part for slot 0/);
  assert.match(checkLine(wrong), new RegExp(`: https://stellar\\.expert/explorer/testnet/tx/${"aa".repeat(32)}$`), "the terminal shows the transaction");
  assert.equal(lines.find((l) => l.tx === "cc".repeat(32))!.verdict, "info", "the contract had that part: nothing new left");
  assert.ok(has(lines, "info", /^failed transactions of the guardians' accounts.*ledgers 1 to 60: Horizon lists 3 refused parts from the guardians' accounts for this warrant.*in another call, from another account or outside the network does not show/), lines.map((l) => l.text).join("\n"));
  // Nothing that was accepted changes, and no refused part is a failure of the instance.
  assert.equal(lines.filter((l) => l.verdict === "fail" || l.verdict === "unchecked").length, 0);
});

test("a right part refused before the contract took it is a warning: the authority had it from then on; only one refused after is a note", async () => {
  const { sc, right } = await delivered();
  const [p1, p2] = [await right(1, 0), await right(2, 0)];
  const read = (parts: RefusedPartJson[], events: Snapshot["events"] = []) => collect({ ...sc.reader, refusedParts: async () => readingOf(parts) }, sc.info, { readTxs: false }).then((s) => ({ ...s, events: [...s.events, ...events] }));
  const said = (s: Snapshot) => warrantChecks(s, sc.id, TOKEN_PINS).filter((l) => l.tx && /^(aa|bb)+$/.test(l.tx));
  const accepted = (guardian: number, ledger: number): Snapshot["events"][number] => ({ name: "part_accepted", txHash: "ee".repeat(32), ledger, closedAt: "2026-12-27T00:00:00Z", topics: [sc.id], data: { guardian, slot: 0 } });

  // Two guardians before their votes: the authority can open the slot with the two, whatever they deliver later.
  const early = await read([sent(sc, 1, 0, p1, "aa", { ledger: 10 }), sent(sc, 2, 0, p2, "bb", { ledger: 11 })], [accepted(1, 20), accepted(2, 21)]);
  assert.deepEqual(said(early).map((l) => l.verdict), ["warn", "warn"]);
  assert.match(said(early)[0]!.text, /^REFUSED PART: guardian 1, warrant 1, slot 0: .*refused in ledger 10, accepted in ledger 20.*the authority can decrypt it.*refused or accepted, it opens the transfer/);

  const event = (ledger: number) => read([sent(sc, 1, 0, p1, "aa", { ledger })], [accepted(1, 20)]);
  assert.deepEqual([said(await event(21))[0]!.verdict, said(await event(20))[0]!.verdict], ["info", "warn"], "the same ledger does not show it came after");
  const same = said(await event(20))[0]!.text;
  assert.match(same, /in the same ledger, 20, and the order of the two within it is not known/);
  assert.doesNotMatch(same, /sent before/);
  // Past the RPC's window there is no event: the delivery's completion dates it, or nothing does and that is said.
  assert.equal(said(await read([sent(sc, 1, 0, p1, "aa", AFTER)]))[0]!.verdict, "info");
  const undated = said(await read([sent(sc, 1, 0, p1, "aa", BEFORE)]))[0]!;
  assert.equal(undated.verdict, "warn");
  assert.match(undated.text, /nothing read here shows that it had it before this refusal/);
});

test("an accepted delivery Horizon lists as failed is no refusal: the contract contradicts it, and --history asks the archives", async () => {
  const { sc } = await delivered();
  await reveal(sc);
  const held = (await sc.chain.checkedDelivery(sc.id, 2))!.parts.find((p) => p.slot === 0)!;
  const accepted: Snapshot["events"][number] = { name: "part_accepted", txHash: "aa".repeat(32), ledger: 40, closedAt: "2026-12-27T00:00:00Z", topics: [sc.id], data: { guardian: 2, slot: 0 } };
  const listed = sent(sc, 2, 0, held, "aa", { ledger: 2, ...BEFORE });
  const base = await collect({ ...sc.reader, refusedParts: async () => readingOf([listed]) }, sc.info, { readTxs: false });
  for (const [s, why] of [
    [{ ...base, events: [...base.events, accepted] }, /the contract emitted part_accepted in that very transaction \(ledger 40\): Horizon contradicts the contract/],
    // Past the RPC's window the event is gone, and the bytes are those the contract holds.
    [base, /the very bytes the contract holds as guardian 2's part for slot 0/],
  ] as [Snapshot, RegExp][]) {
    const lines = warrantChecks(s, sc.id, TOKEN_PINS);
    assert.ok(!lines.some((l) => /^REFUSED PART/.test(l.text)));
    const l = lines.find((x) => x.tx === listed.tx && /refused parts/.test(x.text))!;
    assert.equal(l.verdict, "unchecked");
    assert.match(l.text, why);
    const a = holderLookup(s, s.transfers[0]!.transfer.from);
    assert.deepEqual([a.named[0]!.refusedParts, a.named[0]!.refusedGaps.length], [[], 1]);
  }
  // The same bytes sent again after the delivery was complete are a repetition, and an accepted event of another transaction leaves the refusal one.
  const again = (over: Partial<RefusedPartJson>, events: Snapshot["events"]) => warrantChecks({ ...base, refused: { read: readingOf([{ ...listed, tx: "bb".repeat(32), ...over }]) }, events: [...base.events, ...events] }, sc.id, TOKEN_PINS).find((l) => l.tx === "bb".repeat(32))!.verdict;
  assert.deepEqual([again(AFTER, []), again({}, [accepted])], ["info", "warn"]);

  // The transaction is recorded as a success: it is asked about as a failed one all the same, once.
  const info = { ...sc.info, contract: sc.chain.contractId };
  const log = (outcome: "success" | "failed") => ({ contract: info.contract, transactions: [{ hash: listed.tx, ledger: 40, outcome, events: ["part_accepted"], contract: info.contract, fn: "deliver_item" }] }) as unknown as Parameters<typeof recordedTransactions>[2];
  const asked = (outcome: "success" | "failed") => recordedTransactions(info, null, log(outcome), [listed]).filter((t) => t.hash === listed.tx).map((t) => t.expected);
  assert.deepEqual([asked("success"), asked("failed")], [["success", "failed"], ["failed"]]);
});

test("a transaction without the guardian's signature is not laid to the guardian: it is not checked, and says why", async () => {
  const { sc, smuggled } = await delivered();
  const stranger = Keypair.random();
  const victim = sc.ctxs[1]!.identity.address;
  // Horizon lists a stranger's transaction, which names guardian 2 as its author, under guardian 2's account.
  const forged = record(stranger, { ledger: 200, args: [u32Val(sc.id), addrVal(victim), u32Val(0), bytesVal(smuggled.u), bytesVal(smuggled.v), bytesVal(smuggled.proof)] });
  const lists = Object.fromEntries(sc.ctxs.map((c, i) => [c.identity.address, i === 1 ? [forged] : [record(stranger, { ledger: 190, fn: "approve", args: [u32Val(1)] })]]));
  const reader = { ...sc.reader, refusedParts: (accounts: string[]) => readRefusedParts({ contract: CONTRACT, accounts }, horizon(lists).get) };
  await reveal(sc);
  const s = await collect(reader, sc.info, { readTxs: false });
  assert.equal(s.refused!.read!.parts[0]!.signed, false);
  const lines = warrantChecks(s, sc.id, TOKEN_PINS);
  assert.ok(!lines.some((l) => /^REFUSED PART/.test(l.text)));
  const skip = lines.find((l) => l.tx === forged.hash)!;
  assert.equal(skip.verdict, "unchecked");
  assert.match(skip.text, /no signature of that account's own key.*NOT laid to the guardian/);
  assert.ok(has(lines, "info", /Horizon lists no refused part from the guardians' accounts for this warrant, apart from 1 not checked below\./));
  const a = holderLookup(s, s.transfers[0]!.transfer.from);
  assert.deepEqual(a.named[0]!.refusedParts, []);
  const text = holderLines(a).join("\n");
  assert.doesNotMatch(text, /not kept|guardian 2 sent/);
  assert.match(text, new RegExp(`SKIP .*NOT laid to the guardian.*${forged.hash}`));
  // The archives are not asked about it either, and one for a warrant that does not exist is no warning.
  assert.ok(!recordedTransactions(sc.info, null, null, s.refused!.read!.parts).some((t) => t.hash === forged.hash));
  const nowhere = setupChecks({ ...s, refused: { read: readingOf([sent(sc, 2, 0, smuggled, "aa", { warrant: 9, signed: false })]) } }).filter((l) => l.tx === "aa".repeat(32));
  assert.deepEqual(nowhere.map((l) => l.verdict), nowhere.length ? ["unchecked"] : []);
  assert.equal(nowhere.length, 1);
});

test("a part sent in another guardian's name is said as such", async () => {
  const { sc, smuggled } = await delivered();
  const s = await collect({ ...sc.reader, refusedParts: async () => readingOf([sent(sc, 2, 0, smuggled, "aa", { caller: sc.ctxs[0]!.identity.address }), sent(sc, 2, 0, smuggled, "cc", { slot: null, caller: null, u: "", v: "", proof: "" })]) }, sc.info, { readTxs: false });
  const lines = warrantChecks(s, sc.id, TOKEN_PINS);
  assert.match(lines.find((l) => l.tx === "aa".repeat(32))!.text, /guardian 2.*in guardian 1's name/);
  assert.match(lines.find((l) => l.tx === "cc".repeat(32))!.text, /no slot/);
});

test("a trail that could not be read is not checked, and one that was never looked for says so: neither reads as no refusal", async () => {
  const { sc } = await delivered();
  const lines = async (reader: Partial<Scenario["reader"]>, info = {}) => warrantChecks(await collect({ ...sc.reader, ...reader }, { ...sc.info, ...info }, { readTxs: false }), sc.id, TOKEN_PINS);
  assert.ok(has(await lines({ refusedParts: async () => Promise.reject(new Error("Horizon answered HTTP 503")) }), "unchecked", /refused parts.*HTTP 503/));
  assert.ok(has(await lines({ refusedParts: async () => readingOf([], { fromLedger: 40, oldestLedger: 40 }) }, { deployedLedger: 5 }), "unchecked", /before ledger 40/));
  const without = await lines({});
  assert.ok(has(without, "info", /did not look for refused parts/));
  assert.ok(!has(without, "unchecked", /./));
  assert.ok(has(await lines({ refusedParts: async () => readingOf([]) }), "info", /: Horizon lists no refused part from the guardians' accounts for this warrant\. .*a refused part it left out would not show here/));
});

test("the holder of a transfer a warrant names is told of the parts refused on it", async () => {
  const { sc, smuggled } = await delivered();
  await reveal(sc);
  const s = await collect({ ...sc.reader, refusedParts: async () => readingOf([sent(sc, 2, 0, smuggled, "aa")]) }, sc.info, { readTxs: false });
  const a = holderLookup(s, s.transfers[0]!.transfer.from);
  assert.deepEqual(a.named[0]!.refusedParts, [{ guardian: 2, slot: 0, tx: "aa".repeat(32), right: false, takenLater: false }]);
  assert.match(holderLines(a).join("\n"), /not kept +guardian 2 sent a part for slot 0, which the contract refused.*the authority can read it in the failed transaction a{64}/);
  const none = holderLookup({ ...s, refused: { read: readingOf([]) } }, s.transfers[0]!.transfer.from);
  assert.match(holderLines(none).join("\n"), /not kept +Horizon lists no refused part from the guardians' accounts for this warrant$/m);
  assert.doesNotMatch(holderLines(none).join("\n"), /SKIP/);
  const p = (await sc.chain.checkedDelivery(sc.id, 1))!.parts.find((x) => x.slot === 0)!;
  const repeated = holderLookup({ ...s, refused: { read: readingOf([sent(sc, 1, 0, p, "cc", AFTER)]) } }, s.transfers[0]!.transfer.from);
  assert.match(holderLines(repeated).join("\n"), /not kept +Horizon lists refused parts for this warrant, each a repetition/);
  // A snapshot from before refused parts were read does not pass for one with none.
  const { refused: _r, ...old } = s;
  const silentOne = holderLookup(old, s.transfers[0]!.transfer.from);
  assert.match(silentOne.named[0]!.refusedNone!, /^not recorded/);
  assert.match(holderLines(silentOne).join("\n"), /not kept +not recorded: this reading did not look for parts the contract refused/);
  // A right part refused before the contract took one for that slot: the holder is told, too.
  const { right } = { right: await makePart(1, shareOf(sc, 1), (await sc.chain.blindedPoints(sc.id))![0]!, (await sc.chain.authority(sc.auth.address))!.key, instanceOf(sc), sc.id, 0) };
  const early = holderLookup({ ...s, refused: { read: readingOf([sent(sc, 1, 0, right, "bb", BEFORE)]) } }, s.transfers[0]!.transfer.from);
  assert.match(holderLines(early).join("\n"), /not kept +guardian 1 sent its part for slot 0, which the contract refused before it took one for that slot/);
});

test("npm run holder with Horizon away: the refused parts are a SKIP with the reason, and the answer is incomplete", async () => {
  const { sc } = await delivered();
  await reveal(sc);
  const ask = async (refusedParts: NonNullable<Scenario["reader"]["refusedParts"]>, ...more: string[]) => {
    const out: string[] = [];
    const account = (await sc.snapshot()).transfers[0]!.transfer.from;
    const code = await runHolder(parseHolderArgs([account, "--contract", sc.info.contract, "--token", sc.info.token, ...more]), { out: (l) => out.push(l), root: REPO_ROOT, env: {}, reader: () => ({ reader: { ...sc.reader, refusedParts }, info: sc.info }), sleep: async () => undefined });
    return { code, text: out.join("\n") };
  };
  const down = async () => Promise.reject(new Error("Horizon answered HTTP 503"));
  const away = await ask(down);
  assert.equal(away.code, 3);
  assert.match(away.text, /SKIP +refused parts were NOT looked for.*HTTP 503/);
  const json = await ask(down, "--json");
  assert.equal(json.code, 3);
  assert.match(json.text, /"refusedGaps"[\s\S]*HTTP 503/);
  const whole = await ask(async () => readingOf([], { toLedger: 1_000_000_000 }));
  assert.equal(whole.code, 0, whole.text);
  assert.doesNotMatch(whole.text, /SKIP/);
});

async function reveal(sc: Scenario): Promise<void> {
  passNotice(sc);
  await sc.chain.revealScope(sc.auth.keypair, sc.id, await scopeFromTransfers(sc.transfers, [{ txHash: sc.t1.event.txHash }]), await saltOf(sc));
}

async function saltOf(sc: Scenario): Promise<Uint8Array> {
  const { decodeScope, openEnvelope, scopeEnvelopeInfo } = await import("@warrant/core");
  const w = (await sc.chain.warrant(sc.id))!;
  return decodeScope(openEnvelope(sc.auth.box, 3, await sc.chain.envelope(sc.id), scopeEnvelopeInfo(instanceOf(sc), w.authority, w.legalBasisHash, w.scopeHash))).salt;
}

// ---------------------------------------------------------------- the recorded runs

const recorded = (path: string): Snapshot => parseSnapshot(readFileSync(join(REPO_ROOT, path), "utf8"));

test("the recorded demo shows guardian 2's refused part of the transfer the warrant does not name", () => {
  const s = recorded("contracts/warrant/evidence/testnet-demo-checked-dec27-snapshot.json");
  const w = warned(warrantChecks(s, 1, TOKEN_PINS)).filter((t) => /^REFUSED PART/.test(t));
  assert.equal(w.length, 1);
  assert.match(w[0]!, /guardian 2, warrant 1, slot 0/);
  assert.match(s.refused!.read!.parts[0]!.tx, /^f526a293/);
});

test("the recorded checked run shows the parts sent as attacks, each a transaction of its record", () => {
  const s = recorded("reference/checked-snapshot.json");
  const attacks = (JSON.parse(readFileSync(join(REPO_ROOT, "contracts/warrant/evidence/testnet-checked-dec27.json"), "utf8")) as { attacks: { id: string; hash: string; function: string }[] }).attacks.filter((a) => a.function === "deliver_item");
  const lines = warrantChecks(s, 1, TOKEN_PINS);
  for (const a of attacks) {
    const l = lines.find((x) => x.tx === a.hash);
    assert.equal(l?.verdict, a.id === "part-repeated" ? "info" : "warn", a.id);
  }
  assert.equal(s.refused!.read!.parts.length, attacks.length);
  // With --history each of them is also held against the network's archives.
  const txs = recordedTransactions({ contract: s.contract, registry: s.registry, auditorId: s.auditorId, token: s.token }, null, null, s.refused?.read?.parts);
  assert.deepEqual(txs.map((t) => [t.hash, t.expected, t.fn, t.contract]).sort(), attacks.map((a) => [a.hash, "failed", "deliver_item", s.contract]).sort());
});

test("--watch prints a part refused since the last look", async () => {
  const { sc, smuggled } = await delivered();
  const parts: RefusedPartJson[] = [];
  const out: string[] = [];
  const reader = { ...sc.reader, refusedParts: async () => readingOf([...parts]) };
  await runVerify(
    { setup: false, warrants: [], reference: false, contract: sc.info.contract, watch: 1, rounds: 2 },
    { out: (l) => out.push(l), root: REPO_ROOT, env: {}, reader: () => ({ reader, info: sc.info }), sleep: async () => void parts.push(sent(sc, 2, 0, smuggled, "aa")), registry: quorumOnly },
  );
  assert.match(out.join("\n"), new RegExp(`warrant 1: the contract refused a part guardian 2 sent for slot 0: https://\\S+/${"aa".repeat(32)}`));
});

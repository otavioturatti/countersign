/**
 * Checked warrants, end to end offline: the authority opens one with its
 * blinded points, the guardians check the points before they approve, the
 * contract verifies every part when it is posted, the authority opens the
 * transfer, and verify recomputes all of it.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { ContractError } from "@warrant/chain";
import { CHECKED_DELIVERY_MARGIN, H, MAX_ITEMS, MAX_ORDER_TEXT, blindedPoints, decodeScope, instanceCtx, makePart, mul, networkId, openEnvelope, pointToBytes, scopeEnvelopeInfo, toHex } from "@warrant/core";

import { toCheckedDelivery } from "../../chain/src/scval.js";
import { TESTNET } from "../../chain/src/network.js";
import { openResult, openWarrant, publishTrail, requestExtension, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { approvalCode } from "../../guardian/src/decide.js";
import { approveAndDeliver, deliverWarrant, publishWarrant, recordWarrantApproval, reviewWarrant, runNext, warrantWork } from "../../guardian/src/guardian.js";
import { render, type GuardianEvent } from "../../guardian/src/messages.js";
import { loadShare } from "../../guardian/src/secrets.js";
import { evidenceChecks, warrantChecks, type CheckLine } from "../src/checks.js";
import { evidenceFromOpening } from "../src/evidence.js";
import { LEGAL, TOKEN_PINS, approveWith, passNotice, scenario, type Scenario } from "./helpers.js";

const silent = { waitSeconds: 0, emit: () => undefined, recordFromReading: true };
const has = (l: CheckLine[], v: CheckLine["verdict"], re: RegExp) => l.some((x) => x.verdict === v && re.test(x.text));
const bad = (l: CheckLine[]) => l.filter((x) => x.verdict === "fail" || x.verdict === "warn").map((x) => x.text);
const refused = (name: string) => (err: unknown) => err instanceof ContractError && err.errorName === name;
const instanceOf = (sc: Scenario) => instanceCtx(networkId(TESTNET.passphrase), sc.chain.contractId);

async function scopeOf(sc: Scenario, id: number) {
  const w = (await sc.chain.warrant(id))!;
  return decodeScope(openEnvelope(sc.auth.box, 3, await sc.chain.envelope(id), scopeEnvelopeInfo(instanceOf(sc), w.authority, w.legalBasisHash, w.scopeHash)));
}

/** A second warrant whose authority published another point in `slot`. */
async function withWrongPoint(sc: Scenario, slot: number): Promise<number> {
  const open = sc.chain.openCheckedWarrant.bind(sc.chain);
  sc.chain.openCheckedWarrant = (signer, a) => open(signer, { ...a, points: a.points.map((p, j) => (j === slot ? pointToBytes(sc.t2.transfer.rE) : p)) });
  const items = await scopeFromTransfers(sc.transfers, [{ txHash: sc.t1.event.txHash }]);
  const o = await openWarrant(sc.chain, sc.auth, { items, legalText: LEGAL, noticeIn: 190, expiresIn: 180 });
  sc.chain.openCheckedWarrant = open;
  sc.instance.sealedDocuments[toHex(o.legalHash)] = o.legalDocument;
  sc.info.sealedDocuments![toHex(o.legalHash)] = o.legalDocument;
  return o.id;
}

/** Guardians that approve and post whatever the points are, as a dishonest pair would. */
async function carelessly(sc: Scenario, id: number, guardians: number[]): Promise<void> {
  const w = (await sc.chain.warrant(id))!;
  const points = (await sc.chain.blindedPoints(id))!;
  const A = (await sc.chain.authority(w.authority))!.key;
  for (const g of guardians) {
    const c = sc.ctxs[g - 1]!;
    if ((await sc.chain.authority(w.authority))!.state !== "Active") await sc.chain.approveAuthority(c.identity.keypair, w.authority);
    await sc.chain.approve(c.identity.keypair, id);
  }
  for (const g of guardians) {
    const c = sc.ctxs[g - 1]!;
    for (const [slot, b] of points.entries()) await sc.chain.deliverItem(c.identity.keypair, id, slot, makePart(g, loadShare(c.home, sc.chain.contractId)!.share, b, A, instanceOf(sc), id, slot));
  }
}

test("a checked warrant from opening to the published trail: parts verified when posted, the amount opened, verify agrees", async () => {
  const sc = await scenario({ checked: true });
  const { chain, id } = sc;
  assert.equal(chain.txs.at(-1)!.method, "open_checked_warrant", "the default where the build has it");
  const scope = await scopeOf(sc, id);
  assert.deepEqual((await chain.blindedPoints(id))!.map(toHex), blindedPoints(scope.items, scope.salt).map(toHex));

  const rv = await reviewWarrant(sc.ctxs[0]!, id);
  assert.ok(rv.allOk, JSON.stringify(rv.checks.filter((c) => !c.ok)));
  assert.ok(rv.checks.some((c) => c.id === "points" && c.ok));

  const events: GuardianEvent[] = [];
  await approveAndDeliver(sc.ctxs[1]!, id, silent);
  await approveAndDeliver(sc.ctxs[0]!, id, { ...silent, emit: (e) => events.push(e) });
  await approveAndDeliver(sc.ctxs[1]!, id, silent);
  assert.deepEqual(events.flatMap((e) => (e.kind === "part-accepted" ? [e.done] : [])), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(events.at(-1)!.kind, "delivered");
  for (const e of events) for (const lang of ["en", "pt"] as const) assert.ok(render(lang, e).length > 0);
  assert.equal(chain.txs.filter((t) => t.method === "deliver_item").length, 2 * MAX_ITEMS, "always eight per guardian");
  const st = await chain.status(id);
  assert.equal(st.state, "Delivered");
  assert.deepEqual([st.delivered, st.unpublished], [[1, 2], []]);

  const r = await openResult(chain, sc.auth, sc.transfers, id);
  assert.equal(r.events[0]!.amount, 250_000_000n);
  assert.ok(r.events[0]!.cTransferOk && r.events[0]!.channelsAgree);
  assert.deepEqual(r.deliveries, [{ guardian: 2, items: 1, proofsOk: true }, { guardian: 1, items: 1, proofsOk: true }].sort((a, b) => st.approvals.indexOf(a.guardian) - st.approvals.indexOf(b.guardian)));
  const evidence = evidenceFromOpening(chain.contractId, id, r.events[0]!, {});

  // Sealed: verify checks every part and says nothing of which transfers.
  const before = warrantChecks(await sc.snapshot(), id, TOKEN_PINS);
  assert.deepEqual(bad(before), []);
  assert.ok(has(before, "ok", /8 blinded points were published.*neither its transfers nor how many/));
  for (const g of [1, 2]) assert.ok(has(before, "ok", new RegExp(`guardian ${g} delivered .*accepted its 8 parts`)));
  assert.equal(evidenceChecks(await sc.snapshot(), evidence, TOKEN_PINS).verdict, "PENDING");

  passNotice(sc);
  // A guardian's own command reveals the scope; nothing is left to publish.
  assert.equal(await publishWarrant(sc.ctxs[0]!, id, () => undefined), true);
  assert.equal((await publishTrail(chain, sc.auth, id)).length, 0);
  const snap = await sc.snapshot();
  const after = warrantChecks(snap, id, TOKEN_PINS);
  assert.deepEqual(bad(after).filter((t) => !/legal basis/.test(t)), []);
  assert.ok(has(after, "ok", /8 blinded points, recomputed here.*1 for the transfers named, 7 that stand for none/));
  assert.ok(has(after, "ok", /trail published: scope revealed; every part was checked by the contract/));
  const ev = evidenceChecks(snap, evidence, TOKEN_PINS);
  assert.equal(ev.verdict, "ACCEPTED", JSON.stringify(ev.lines));
  assert.equal((await chain.challengePoint(sc.ctxs[2]!.identity.keypair, id, 0)).valid, true);
  await assert.rejects(chain.deliver(sc.ctxs[2]!.identity.keypair, id, new Uint8Array(32), new Uint8Array(1)), refused("NotApprover"));
});

test("a delivery that stops midway goes on where it stopped, from the last slot down to the first", async () => {
  const sc = await scenario({ checked: true });
  const { chain, id } = sc;
  const [g1, g2] = [sc.ctxs[0]!, sc.ctxs[1]!];
  await approveAndDeliver(g2, id, silent);
  await approveAndDeliver(g1, id, silent);
  const real = chain.deliverItem.bind(chain);
  let sent = 0;
  chain.deliverItem = async (...a) => {
    if (sent === 3) throw new Error("the network went away");
    sent += 1;
    return real(...a);
  };
  await assert.rejects(deliverWarrant(g2, id, () => undefined), /network went away/);
  assert.deepEqual((await chain.checkedDelivery(id, 2))!.parts.map((p) => p.slot), [5, 6, 7], "from the last slot down");
  assert.deepEqual((await warrantWork(g2)).deliver, [id], "still this guardian's to deliver");
  // Guardian 1 has all eight, guardian 2 only slots no transfer is in: nothing opens yet.
  await assert.rejects(openResult(chain, sc.auth, sc.transfers, id), /need 2 valid deliveries, have 1/);
  assert.ok(has(warrantChecks(await sc.snapshot(), id, TOKEN_PINS), "info", /guardian 2 posted 3 of 8 parts; each verifies here/));
  // The next was accepted, and only its answer was lost: the contract's AlreadyDelivered is not an error here.
  const read = chain.checkedDelivery.bind(chain);
  chain.deliverItem = real;
  await chain.deliverItem(g2.identity.keypair, id, 4, makePart(2, loadShare(g2.home, chain.contractId)!.share, (await chain.blindedPoints(id))![4]!, (await chain.authority(sc.auth.address))!.key, instanceOf(sc), id, 4));
  chain.checkedDelivery = async (w, g) => {
    const d = await read(w, g);
    return d && { ...d, parts: d.parts.filter((p) => p.slot !== 4) };
  };
  await deliverWarrant(g2, id, () => undefined);
  chain.checkedDelivery = read;
  assert.deepEqual((await chain.warrant(id))!.delivered, [1, 2]);
  assert.equal(await deliverWarrant(g2, id, () => undefined), null, "nothing left");
});

/** Guardian g's right part for `slot`, posted outside its command. */
async function postOne(sc: Scenario, id: number, g: number, slot: number): Promise<void> {
  const c = sc.ctxs[g - 1]!;
  await sc.chain.deliverItem(c.identity.keypair, id, slot, makePart(g, loadShare(c.home, sc.chain.contractId)!.share, (await sc.chain.blindedPoints(id))![slot]!, (await sc.chain.authority(sc.auth.address))!.key, instanceOf(sc), id, slot));
}

test("a delivery cut off by the expiry is still a delivery: the authority can open, so the guardian reveals at the notice date, and everyone says so", async () => {
  const sc = await scenario({ checked: true });
  const { chain, id } = sc;
  const [g1, g2] = [sc.ctxs[0]!, sc.ctxs[1]!];
  await approveAndDeliver(g1, id, silent);
  // Guardian 2 plays with the authority: it approves, and posts only the slot of the transfer.
  await chain.approveAuthority(g2.identity.keypair, sc.auth.address);
  await chain.approve(g2.identity.keypair, id);
  await postOne(sc, id, 2, 0);
  const real = chain.deliverItem.bind(chain);
  let left = 8;
  chain.deliverItem = async (...a) => {
    left -= 1;
    if (left === 0) chain.clock = (await chain.warrant(id))!.expiresAt + 1; // the network is slow, and the expiry comes before the last part
    return real(...a);
  };
  await assert.rejects(deliverWarrant(g1, id, () => undefined), /expired with 7 of this guardian's 8 parts accepted.*counts as a delivery/);
  // The transfers take the first slots, posted last: cut off before them, the delivery opened nothing.
  await assert.rejects(openResult(chain, sc.auth, sc.transfers, id), /need 2 valid deliveries, have 1/);
  chain.deliverItem = real;
  assert.deepEqual((await chain.warrant(id))!.delivered, []);
  assert.deepEqual((await chain.status(id)).partial, [2, 1].sort((a, b) => a - b));
  const work = await warrantWork(g1);
  assert.deepEqual([work.deliver, work.publishLater.map((p) => p.id)], [[], [id]], "past the expiry nothing to deliver, and a reveal owed");

  passNotice(sc);
  assert.deepEqual((await warrantWork(g1)).publish, [id]);
  const events: GuardianEvent[] = [];
  assert.equal(await publishWarrant(g1, id, (e) => events.push(e)), true);
  assert.deepEqual(events.map((e) => e.kind), ["revealed", "trail-published"]);
  assert.equal((await chain.status(id)).state, "Published");
  assert.deepEqual((await warrantWork(g1)).published, [id]);
});

test("two partial deliveries that meet on a slot: the authority reads the amount, and verify, LATE and the guardian's list all name them", async () => {
  const sc = await scenario({ checked: true });
  const { chain, id } = sc;
  for (const g of [sc.ctxs[0]!, sc.ctxs[1]!]) {
    if ((await chain.authority(sc.auth.address))!.state !== "Active") await chain.approveAuthority(g.identity.keypair, sc.auth.address);
    await chain.approve(g.identity.keypair, id);
  }
  // The guardians' approval records, as their commands write them.
  for (const g of [sc.ctxs[0]!, sc.ctxs[1]!]) recordWarrantApproval(g, id, await reviewWarrant(g, id));
  await postOne(sc, id, 1, 7);
  await postOne(sc, id, 1, 0);
  assert.ok(!has(warrantChecks(await sc.snapshot(), id, TOKEN_PINS), "warn", /the parts of two guardians are on chain/), "one guardian's parts open nothing");
  await postOne(sc, id, 2, 0);
  assert.equal((await openResult(chain, sc.auth, sc.transfers, id)).events[0]!.amount, 250_000_000n);
  const before = warrantChecks(await sc.snapshot(), id, TOKEN_PINS);
  assert.ok(has(before, "warn", /slot\(s\) 0: the parts of two guardians are on chain, so the authority can already open the transfer there if the sealed scope names one, while the contract lists 0 guardian\(s\) as delivered/));
  assert.ok(has(before, "info", /guardian 1 posted 2 of 8 parts/));
  // A contract that left them out of its own list is caught.
  const lying = await sc.snapshot();
  lying.warrants[0]!.status.partial = [2];
  assert.ok(has(warrantChecks(lying, id, TOKEN_PINS), "fail", /lists \[2\] as partly delivered, but guardians \[1,2\] posted some of their parts/));

  chain.clock += 200 + chain.profile.grace;
  assert.equal((await chain.status(id)).state, "Late");
  assert.ok(has(warrantChecks(await sc.snapshot(), id, TOKEN_PINS), "warn", /LATE: .*scope not revealed; guardians 1 and 2 posted only some of their parts/));
  for (const g of [sc.ctxs[0]!, sc.ctxs[1]!]) assert.deepEqual((await warrantWork(g)).publish, [id]);
  assert.equal(await publishWarrant(sc.ctxs[1]!, id, () => undefined), true, "any one of them reveals it");
  const after = warrantChecks(await sc.snapshot(), id, TOKEN_PINS);
  assert.ok(has(after, "ok", /state Published/));
  assert.ok(has(after, "info", /slot\(s\) 0: the parts of two guardians are on chain, so the authority can open the transfer the scope names there/));
  await assert.rejects(postOne(sc, id, 1, 3), refused("Expired"));
});

test("two partial deliveries that meet on an empty slot open nothing, and verify says so once the scope is public", async () => {
  const sc = await scenario({ checked: true });
  const { chain, id } = sc;
  for (const g of [sc.ctxs[0]!, sc.ctxs[1]!]) {
    if ((await chain.authority(sc.auth.address))!.state !== "Active") await chain.approveAuthority(g.identity.keypair, sc.auth.address);
    await chain.approve(g.identity.keypair, id);
    recordWarrantApproval(g, id, await reviewWarrant(g, id));
  }
  await postOne(sc, id, 1, 7);
  await postOne(sc, id, 2, 7);
  await assert.rejects(openResult(chain, sc.auth, sc.transfers, id), /need 2 valid deliveries/);
  assert.ok(has(warrantChecks(await sc.snapshot(), id, TOKEN_PINS), "warn", /slot\(s\) 7: .*if the sealed scope names one/), "sealed: nobody can tell from outside");
  passNotice(sc);
  assert.equal(await publishWarrant(sc.ctxs[0]!, id, () => undefined), true);
  const after = warrantChecks(await sc.snapshot(), id, TOKEN_PINS);
  assert.ok(has(after, "info", /slot\(s\) 7: the parts of two guardians are on chain, but the scope names no transfer there: they open nothing/));
  assert.ok(!after.some((l) => /can (already )?open the transfer/.test(l.text)));
});

test("an approver that posted nothing also reveals at the notice date when the others gave parts, ordinary or checked", async () => {
  for (const checked of [true, false]) {
    const sc = await scenario({ checked });
    const { chain, id } = sc;
    const [g1, g2, g3] = [sc.ctxs[0]!, sc.ctxs[1]!, sc.ctxs[2]!];
    recordWarrantApproval(g3, id, await reviewWarrant(g3, id));
    await chain.approveAuthority(g3.identity.keypair, sc.auth.address);
    await chain.approve(g3.identity.keypair, id);
    assert.deepEqual((await warrantWork(g3)).publishLater, [], "nobody gave anything yet: nothing is owed");
    await approveAndDeliver(g1, id, silent);
    const w = (await chain.warrant(id))!;
    assert.ok(w.approvals.includes(3) && !w.delivered.includes(3) && w.delivered.length > 0, `checked ${checked}`);
    assert.deepEqual((await warrantWork(g3)).publishLater.map((p) => p.id), [id]);
    assert.deepEqual((await warrantWork(g2)).publishLater, [], "guardian 2 did not approve: nothing is asked of it");
    chain.clock = w.expiresAt + 1;
    passNotice(sc);
    assert.deepEqual((await warrantWork(g3)).publish, [id]);
    const events: GuardianEvent[] = [];
    await runNext(g3, { waitSeconds: 0, emit: (e) => events.push(e) });
    assert.ok(events.some((e) => e.kind === "revealed"), `checked ${checked}: ${JSON.stringify(events)}`);
    assert.equal((await chain.status(id)).state, "Published");
  }
});

test("too close to the expiry a guardian does not begin a checked delivery, nor vote for one; one it began it finishes", async () => {
  const sc = await scenario({ checked: true });
  const { chain, id } = sc;
  const [g1, g2, g3] = [sc.ctxs[0]!, sc.ctxs[1]!, sc.ctxs[2]!];
  await approveAndDeliver(g1, id, silent);
  const { expiresAt } = (await chain.warrant(id))!;
  chain.clock = expiresAt - CHECKED_DELIVERY_MARGIN + 1;
  const txs = chain.txs.length;
  const rv = await reviewWarrant(g3, id);
  assert.ok(rv.checks.some((c) => c.id === "dates" && !c.ok && /less than 120 s/.test(c.en)));
  await assert.rejects(approveAndDeliver(g3, id, silent), /less than 120 s .*Nothing was voted or posted/);
  assert.equal(chain.txs.length, txs, "no vote either");
  // The colluding guardian approves seconds before the expiry: the honest one, waiting, posts nothing.
  await chain.approveAuthority(g2.identity.keypair, sc.auth.address);
  await chain.approve(g2.identity.keypair, id);
  await assert.rejects(approveAndDeliver(g1, id, silent), /less than 120 s/);
  await assert.rejects(deliverWarrant(g1, id, () => undefined), /less than 120 s/);
  assert.equal(await chain.checkedDelivery(id, 1), null);
  // At the margin itself it begins, and a delivery already begun goes on inside it.
  chain.clock = expiresAt - CHECKED_DELIVERY_MARGIN;
  const real = chain.deliverItem.bind(chain);
  chain.deliverItem = async (...a) => {
    const r = await real(...a);
    chain.clock = expiresAt - 10;
    chain.deliverItem = async () => {
      throw new Error("the network went away");
    };
    return r;
  };
  await assert.rejects(deliverWarrant(g1, id, () => undefined), /network went away/);
  chain.deliverItem = real;
  assert.equal((await chain.checkedDelivery(id, 1))!.parts.length, 1);
  await deliverWarrant(g1, id, () => undefined);
  assert.deepEqual((await chain.warrant(id))!.delivered, [1]);
  // The authority's command does not open a checked warrant nobody could deliver.
  const items = await scopeFromTransfers(sc.transfers, [{ txHash: sc.t1.event.txHash }]);
  await assert.rejects(openWarrant(chain, sc.auth, { items, legalText: LEGAL, noticeIn: 190, expiresIn: CHECKED_DELIVERY_MARGIN }), /longer than 120 s/);
});

test("the sealed order of a checked warrant, and of its extension, has one size whatever its text", async () => {
  const sc = await scenario({ checked: true });
  const items = await scopeFromTransfers(sc.transfers, [{ txHash: sc.t1.event.txHash }]);
  const sizes = (d: { boxes: Record<string, string> }) => [...new Set(Object.values(d.boxes).map((b) => b.length))];
  const open = (legalText: string, checked: boolean) => openWarrant(sc.chain, sc.auth, { items, legalText, noticeIn: 190, expiresIn: 180, checked });
  const short = await open("x", true);
  const long = await open("y".repeat(MAX_ORDER_TEXT), true);
  assert.deepEqual(sizes(short.legalDocument), sizes(long.legalDocument));
  assert.equal(sizes(short.legalDocument).length, 1);
  assert.ok(sizes((await open("x", false)).legalDocument)[0]! < sizes(short.legalDocument)[0]!, "an ordinary one keeps its buckets");
  const ext = await requestExtension(sc.chain, sc.auth, short.id, { orderText: "z", noticeIn: 260 });
  assert.deepEqual(sizes(ext.orderDocument), sizes(short.legalDocument));
});

for (const [slot, kind] of [[0, "WrongPoint"], [6, "OutOfScope"]] as const) {
  test(`an authority whose blinded point ${slot} is not the scope's: the review refuses, and after the reveal the contract records it (${kind})`, async () => {
    const sc = await scenario({ checked: true });
    const { chain } = sc;
    const id = await withWrongPoint(sc, slot);
    const rv = await reviewWarrant(sc.ctxs[0]!, id);
    assert.equal(rv.allOk, false);
    assert.deepEqual(rv.checks.filter((c) => !c.ok).map((c) => c.id), ["points"]);
    assert.match(rv.checks.find((c) => c.id === "points")!.en, new RegExp(`blinded points: ${slot + 1} of 8 do NOT match`));
    const txs = chain.txs.length;
    await assert.rejects(approveAndDeliver(sc.ctxs[0]!, id, silent), /automatic check\(s\) failed/);
    assert.equal(chain.txs.length, txs, "nothing written");

    // Two dishonest guardians go along with it.
    await carelessly(sc, id, [1, 2]);
    passNotice(sc);
    await publishTrail(chain, sc.auth, id);
    const open = warrantChecks(await sc.snapshot(), id, TOKEN_PINS);
    assert.ok(has(open, "warn", new RegExp(`VIOLATION of the authority: blinded point ${slot} .*anyone can have the contract record it`)));
    assert.ok(!open.some((l) => l.verdict === "fail"), JSON.stringify(open.filter((l) => l.verdict === "fail")));
    assert.equal((await chain.challengePoint(sc.ctxs[2]!.identity.keypair, id, slot)).valid, false);
    await assert.rejects(chain.challengePoint(sc.ctxs[2]!.identity.keypair, id, slot), refused("AlreadyChallenged"));
    const snap = await sc.snapshot();
    const lines = warrantChecks(snap, id, TOKEN_PINS);
    assert.ok(has(lines, "warn", /recorded by the contract; guardian\(s\) 1, 2 had given a part/));
    assert.ok(has(lines, "ok", new RegExp(`violations recomputed here equal the contract's: ${kind} by guardian 1, ${kind} by guardian 2`)));
    assert.ok(!lines.some((l) => l.verdict === "fail"), JSON.stringify(lines.filter((l) => l.verdict === "fail")));
    // A contract that recorded a fault for a right point, or left out a violation, is caught.
    const false1 = structuredClone(snap);
    const wj = false1.warrants.find((x) => x.id === id)!;
    wj.checked!.faults.push({ slot: 4, guardians: [], recordedAt: 1 });
    assert.ok(has(warrantChecks(false1, id, TOKEN_PINS), "fail", /records blinded point\(s\) 4 as wrong, but they are right/));
    const less = structuredClone(snap);
    less.warrants.find((x) => x.id === id)!.violations.pop();
    assert.ok(has(warrantChecks(less, id, TOKEN_PINS), "fail", /violations differ/));
  });
}

test("between approval and delivery the network shows other points, or none: nothing is delivered, and the confirmation code covers them", async () => {
  const sc = await scenario({ checked: true });
  const { chain, id } = sc;
  const [g1, g2] = [sc.ctxs[0]!, sc.ctxs[1]!];
  await approveAndDeliver(g2, id, silent);
  const code = approvalCode(g1, await reviewWarrant(g1, id));
  const real = chain.blindedPoints.bind(chain);
  const other = pointToBytes(mul(3n, H));
  chain.blindedPoints = async (w) => (await real(w))!.map((p, j) => (j === 7 ? other : p));
  assert.notEqual(approvalCode(g1, await reviewWarrant(g1, id)), code);
  chain.blindedPoints = real;
  await chain.approveAuthority(g1.identity.keypair, sc.auth.address);
  await chain.approve(g1.identity.keypair, id);
  chain.blindedPoints = async (w) => (await real(w))!.map((p, j) => (j === 7 ? other : p));
  await assert.rejects(deliverWarrant(g2, id, () => undefined), /blinded point\(s\) 8 on the network are not the ones of the sealed scope/);
  // An RPC that hides the points gets a sealed bundle offered, which the contract refuses.
  chain.blindedPoints = async () => null;
  await assert.rejects(deliverWarrant(g2, id, () => undefined), refused("CheckedWarrant"));
  assert.equal(await chain.checkedDelivery(id, 2), null);
});

test("the contract refuses a wrong part, and verify catches one that a contract should not hold", async () => {
  const sc = await scenario({ checked: true });
  const { chain, id } = sc;
  await approveWith(sc, null);
  const snap = await sc.snapshot();
  const d = snap.warrants[0]!.checked!.parts[0]!;
  const swapped = structuredClone(snap);
  swapped.warrants[0]!.checked!.parts[0]!.parts[2]!.proof = d.parts[3]!.proof;
  assert.ok(has(warrantChecks(swapped, id, TOKEN_PINS), "fail", new RegExp(`guardian ${d.guardian}: the contract holds part\\(s\\) that do NOT verify here: slot 2`)));
  const short = structuredClone(snap);
  short.warrants[0]!.checked!.parts[0]!.parts.pop();
  assert.ok(has(warrantChecks(short, id, TOKEN_PINS), "fail", /7 of 8 parts on chain, but the contract lists it as delivered/));
  const gone = structuredClone(snap);
  gone.warrants[0]!.checked!.parts.pop();
  assert.ok(has(warrantChecks(gone, id, TOKEN_PINS), "fail", /their parts could not be read: they were NOT checked/));
  // Guardian 3 joins and tries what the contract refuses.
  const g3 = sc.ctxs[2]!;
  const b = (await chain.blindedPoints(id))!;
  const A = (await chain.authority(sc.auth.address))!.key;
  const mine = (slot: number, share = loadShare(g3.home, chain.contractId)!.share) => makePart(3, share, b[slot]!, A, instanceOf(sc), id, slot);
  await assert.rejects(chain.deliverItem(g3.identity.keypair, id, 0, mine(0)), refused("NotApprover"));
  await chain.approve(g3.identity.keypair, id);
  await assert.rejects(chain.deliverItem(g3.identity.keypair, id, 0, mine(1)), refused("BadProof"));
  await assert.rejects(chain.deliverItem(g3.identity.keypair, id, 0, mine(0, 5n)), refused("BadProof"));
  const theirs = (await chain.checkedDelivery(id, 1))!.parts[0]!;
  await assert.rejects(chain.deliverItem(g3.identity.keypair, id, 0, theirs), refused("BadProof"), "another guardian's part");
  await chain.deliverItem(g3.identity.keypair, id, 0, mine(0));
  await assert.rejects(chain.deliverItem(g3.identity.keypair, id, 0, mine(0)), refused("AlreadyDelivered"));
  await assert.rejects(chain.deliverItem(g3.identity.keypair, id, 8, mine(0)), refused("NoSuchItem"));
});

test("an earlier build keeps the ordinary flow, and an ordinary warrant can still be asked for on a new one", async () => {
  const old = await scenario();
  assert.equal(await old.chain.blindedPoints(old.id), null);
  assert.equal((await reviewWarrant(old.ctxs[0]!, old.id)).checks.some((c) => c.id === "points"), false);
  assert.equal((await old.snapshot()).warrants[0]!.checked, undefined);
  const items = await scopeFromTransfers(old.transfers, [{ txHash: old.t1.event.txHash }]);
  const o = { items, legalText: LEGAL, noticeIn: 190, expiresIn: 180 };
  await assert.rejects(openWarrant(old.chain, old.auth, { ...o, checked: true }), /non-existent contract function/);
  const sc = await scenario({ checked: true });
  const w = await openWarrant(sc.chain, sc.auth, { ...o, items: await scopeFromTransfers(sc.transfers, [{ txHash: sc.t1.event.txHash }]), checked: false });
  assert.equal(w.checked, false);
  assert.equal(await sc.chain.blindedPoints(w.id), null);
  // The review says so where the build could have checked the parts, and only there.
  const said = (rv: Awaited<ReturnType<typeof reviewWarrant>>) => rv.notes.some((n) => /ORDINARY warrant/.test(n.en) && /ORDINÁRIA/.test(n.pt));
  sc.instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  const rv = await reviewWarrant(sc.ctxs[0]!, w.id);
  assert.ok(said(rv) && rv.allOk);
  assert.ok(!said(await reviewWarrant(sc.ctxs[0]!, sc.id)) && !said(await reviewWarrant(old.ctxs[0]!, old.id)));
  await assert.rejects(sc.chain.deliverItem(sc.ctxs[0]!.identity.keypair, w.id, 0, { u: new Uint8Array(64), v: new Uint8Array(64), proof: new Uint8Array(80) }), refused("NotApproved"));
});

test("checked_delivery as the RPC gives it: a map by slot, whatever its order", () => {
  const part = (n: number) => ({ u: Buffer.alloc(64, n), v: Buffer.alloc(64, n + 1), proof: Buffer.alloc(80, n + 2) });
  const d = toCheckedDelivery({ parts: { "7": part(1), "0": part(2) }, completed_at: undefined });
  assert.deepEqual(d.parts.map((p) => [p.slot, p.u[0], p.proof.length]), [[0, 2, 80], [7, 1, 80]]);
  assert.equal(d.completedAt, null);
});

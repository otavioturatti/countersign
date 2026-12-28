/**
 * The RPC is not authenticated: what each side reads from the network it
 * checks again before it uses it. These tests make the network lie to the
 * authority (a part of a checked warrant, the sealed scope, a sealed bundle,
 * the transfer itself), and to a guardian between its screen, its vote and
 * its delivery, about one thing at a time.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { be32, bundleHash, concat, deliverPartial, deliveryCtx, deliveryProofToBytes, encodeBundle, encodeScope, instanceCtx, makePart, networkId, pointToBytes, scopeEnvelopeInfo, scopeHash, sealEnvelope, toHex, type CheckedPart, type DeliveryItem } from "@warrant/core";
import { TESTNET, type Warrant } from "@warrant/chain";

import { createAuthority, deliveredItems, openResult, publishableOrders, requestExtension, scopeFromTransfers, UnreadableBundleError } from "../../cli/src/authority-core.js";
import { approvalCode } from "../../guardian/src/decide.js";
import { approveAndDeliver, approveExtension, deliverWarrant, guardianContext, reviewWarrant, type Review } from "../../guardian/src/guardian.js";
import { loadShare, saveShare } from "../../guardian/src/secrets.js";
import { approveWith, scenario, type Scenario } from "./helpers.js";

const silent = { waitSeconds: 0, emit: () => undefined, recordFromReading: true };
const instanceOf = (sc: Scenario) => instanceCtx(networkId(TESTNET.passphrase), sc.chain.contractId);

type Chain = Scenario["chain"];
/** The network shows `lie` in place of its own answers while `run` runs. */
async function lying(chain: Chain, lie: Partial<Chain>, run: () => Promise<void>): Promise<void> {
  const keys = Object.keys(lie) as (keyof Chain)[];
  Object.assign(chain, lie);
  try {
    await run();
  } finally {
    for (const k of keys) delete (chain as Partial<Chain>)[k]; // the class's own method again
  }
}

type Part = CheckedPart & { slot: number };

/** From here on the network shows guardian `g`'s part of `slot` as `change` makes it; the rest as it is. */
function tamper(sc: Scenario, g: number, slot: number, change: (p: Part, all: Part[]) => CheckedPart): () => void {
  const real = sc.chain.checkedDelivery.bind(sc.chain);
  sc.chain.checkedDelivery = async (id, i) => {
    const d = await real(id, i);
    return d && i === g ? { ...d, parts: d.parts.map((p) => (p.slot === slot ? { ...change(p, d.parts), slot } : p)) } : d;
  };
  return () => {
    sc.chain.checkedDelivery = real;
  };
}

test("result, checked warrant: a part the network shows changed is refused by the authority, and never used", async () => {
  const sc = await scenario({ checked: true });
  const { chain, id } = sc;
  await approveWith(sc, null);
  const open = () => openResult(chain, sc.auth, sc.transfers, id);
  assert.equal((await open()).events[0]!.amount, 250_000_000n);

  const point = (await chain.blindedPoints(id))!;
  const A = pointToBytes(sc.auth.A);
  const share = (g: number) => loadShare(sc.ctxs[g - 1]!.home, chain.contractId)!.share;
  const theirs = (await chain.checkedDelivery(id, 2))!.parts.find((p) => p.slot === 0)!;
  const lies: [string, (p: Part, all: Part[]) => CheckedPart][] = [
    ["made with another share", () => makePart(1, 5n, point[0]!, A, instanceOf(sc), id, 0)],
    ["the guardian's own part for a transfer outside the warrant", () => makePart(1, share(1), pointToBytes(sc.t2.transfer.rE), A, instanceOf(sc), id, 0)],
    ["the guardian's own part of another slot", (_p, all) => all.find((p) => p.slot === 3)!],
    ["another guardian's part", () => theirs],
    ["the right proof with another V", (p, all) => ({ ...p, v: all.find((x) => x.slot === 3)!.v })],
  ];
  for (const [name, change] of lies) {
    const restore = tamper(sc, 1, 0, change);
    await assert.rejects(open(), /need 2 valid deliveries, have 1/, name);
    restore();
  }

  // With a third guardian's delivery the transfer opens from the two that hold, and the result names the one that does not.
  await approveAndDeliver(sc.ctxs[2]!, id, silent);
  for (const [name, change] of lies.slice(0, 2)) {
    const restore = tamper(sc, 1, 0, change);
    const r = await open();
    const e = r.events[0]!;
    assert.deepEqual([e.used, e.invalid, e.amount, e.cTransferOk, e.channelsAgree], [[2, 3], [1], 250_000_000n, true, true], name);
    assert.deepEqual(r.deliveries.find((d) => d.guardian === 1), { guardian: 1, items: 0, proofsOk: false }, name);
    assert.ok(r.deliveries.filter((d) => d.guardian !== 1).every((d) => d.proofsOk && d.items === 1), name);
    restore();
  }

  // In a slot that stands for no transfer it opens nothing, and the delivery is still said not to verify.
  const restore = tamper(sc, 1, 6, (_p, all) => all.find((p) => p.slot === 3)!);
  const r = await open();
  assert.deepEqual([r.events[0]!.amount, r.events[0]!.invalid], [250_000_000n, []]);
  assert.deepEqual(r.deliveries.find((d) => d.guardian === 1), { guardian: 1, items: 1, proofsOk: false });
  restore();
});

test("result: a warrant of another authority, and a sealed scope that is not the one of scope_hash, are refused", async () => {
  const sc = await scenario({ checked: true });
  const { chain, id } = sc;
  await approveWith(sc, null);
  const other = createAuthority(`${sc.homes[0]!}-other`, "someone else");
  await assert.rejects(openResult(chain, other, sc.transfers, id), /belongs to another authority/);
  await assert.rejects(requestExtension(chain, other, id, { orderText: "another order", noticeIn: 500 }), /belongs to another authority/);
  await assert.rejects(publishableOrders(chain, other, sc.instance, id), /belongs to another authority/);

  // Anyone can seal to the authority's public key: the box opens, and only the hash tells that the scope is another one.
  const w = (await chain.warrant(id))!;
  const items = await scopeFromTransfers(sc.transfers, [{ txHash: sc.t2.event.txHash }]);
  const box = sealEnvelope([1, 2, 3, 4].map(() => sc.auth.box.publicKey), encodeScope(items, new Uint8Array(32).fill(7)), scopeEnvelopeInfo(instanceOf(sc), w.authority, w.legalBasisHash, w.scopeHash));
  chain.envelope = async () => box;
  await assert.rejects(openResult(chain, sc.auth, sc.transfers, id), /the sealed scope does not match scope_hash/);
});

test("result, ordinary warrant: a sealed or published bundle that is not the one of the commitment is not used", async () => {
  const sc = await scenario();
  const { chain, id } = sc;
  await approveWith(sc, null);
  const items = (await deliveredItems(chain, sc.auth, id, 1))!;
  // The real items twice: every proof in it verifies, and only the commitment tells that guardian 1 did not send it.
  const lie = [...items, ...items];
  const info = concat(new TextEncoder().encode("WARRANT_BUNDLE_ENVELOPE_V1"), instanceOf(sc), be32(id), be32(1));
  const envelope = sealEnvelope([1, 2, 3, 4].map(() => sc.auth.box.publicKey), encodeBundle(lie), info);
  const real = chain.delivery.bind(chain);
  chain.delivery = async (i, g) => {
    const d = await real(i, g);
    return d && g === 1 ? { ...d, envelope } : d;
  };
  await assert.rejects(deliveredItems(chain, sc.auth, id, 1), (e: unknown) => e instanceof UnreadableBundleError && e.guardian === 1);
  await assert.rejects(openResult(chain, sc.auth, sc.transfers, id), /need 2 valid deliveries, have 1/);

  // The same after the publication, when the contract keeps the commitment only and the items come from an event.
  chain.delivery = async (i, g) => {
    const d = await real(i, g);
    return d && g === 1 ? { ...d, envelope: new Uint8Array() } : d;
  };
  chain.published = async () => items;
  assert.equal(toHex(bundleHash(id, 1, (await deliveredItems(chain, sc.auth, id, 1))!)), toHex((await real(id, 1))!.bundleHash));
  chain.published = async () => lie;
  await assert.rejects(deliveredItems(chain, sc.auth, id, 1), UnreadableBundleError);
});

test("result, ordinary warrant: an item whose proof does not hold, or that names another R_e, is refused by the authority, and never used", async () => {
  const sc = await scenario();
  const { chain, id } = sc;
  await approveWith(sc, null);
  const honest = (await deliveredItems(chain, sc.auth, id, 1))!;
  const it = honest[0]!;
  const make = (share: bigint, rE: Uint8Array): DeliveryItem => {
    const d = deliverPartial(1, share, sc.t1.transfer.rE, sc.auth.A, deliveryCtx(instanceOf(sc), id, it.event, rE));
    return { event: it.event, rE, u: pointToBytes(d.U), v: pointToBytes(d.V), proof: deliveryProofToBytes(d.proof) };
  };
  const share = loadShare(sc.ctxs[0]!.home, chain.contractId)!.share;
  const real = chain.delivery.bind(chain);
  // Guardian 1 commits to whatever it sends, so the commitment holds and only the item itself can be refused.
  let sent: DeliveryItem[] = [];
  chain.delivery = async (i, g) => {
    const d = await real(i, g);
    return d && g === 1 ? { ...d, envelope: new Uint8Array(), bundleHash: bundleHash(id, 1, sent) } : d;
  };
  chain.published = async () => sent;
  sent = [make(share, it.rE)];
  assert.equal((await openResult(chain, sc.auth, sc.transfers, id)).events[0]!.amount, 250_000_000n);
  for (const [name, item] of [
    ["a partial of another share", make(5n, it.rE)],
    ["the proof of another item", { ...it, proof: make(share, it.rE).proof }],
    ["another R_e", make(share, pointToBytes(sc.t2.transfer.rE))],
  ] as const) {
    sent = [item];
    await assert.rejects(openResult(chain, sc.auth, sc.transfers, id), /need 2 valid deliveries, have 1/, name);
  }
});

test("result: a transfer the network shows with another commitment or other ciphertexts is not said to check", async () => {
  const sc = await scenario({ checked: true });
  await approveWith(sc, null);
  const shown = async (t: Partial<Scenario["t1"]>) => {
    const real = (await sc.transfers.transferAt(sc.t1.event))!;
    const transfers = { transferAt: async () => ({ ...real, ...t }), transfersOf: async () => [{ ...real, ...t }] };
    return (await openResult(sc.chain, sc.auth, transfers, sc.id)).events[0]!;
  };
  assert.deepEqual([(await shown({})).cTransferOk, (await shown({})).channelsAgree], [true, true]);
  const commitment = await shown({ cTransfer: sc.t2.cTransfer });
  assert.deepEqual([commitment.cTransferOk, commitment.channelsAgree], [false, true]);
  const ciphertexts = await shown({ transfer: { ...sc.t2.transfer, rE: sc.t1.transfer.rE } });
  assert.deepEqual([ciphertexts.cTransferOk, ciphertexts.channelsAgree], [false, false]);
});

test("review: each thing a guardian reads before its vote is checked, and a lie about any of them stops the vote", async () => {
  const sc = await scenario();
  const { chain, id } = sc;
  const g = sc.ctxs[0]!;
  const w = (await chain.warrant(id))!;
  const auth = (await chain.authority(w.authority))!;
  assert.ok((await reviewWarrant(g, id)).allOk);
  const salt = new Uint8Array(32).fill(7);
  const sealed = async (items: Awaited<ReturnType<typeof scopeFromTransfers>>, hash: Uint8Array) => {
    const box = sealEnvelope([...(await chain.guardians()).map((x) => x.x25519), sc.auth.box.publicKey], encodeScope(items, salt), scopeEnvelopeInfo(instanceOf(sc), w.authority, w.legalBasisHash, hash));
    return async () => box;
  };
  const says = (change: Partial<Warrant>) => async () => ({ ...w, ...change });
  const other = await scopeFromTransfers(sc.transfers, [{ txHash: sc.t2.event.txHash }]);
  const none = scopeHash([], salt);
  const lies: [string, string, RegExp, Partial<Chain>][] = [
    ["another scope, sealed to the guardian by someone else", "scope-seal", /does not match scope_hash/, { envelope: await sealed(other, w.scopeHash) }],
    ["a scope with no transfer", "event", /the scope has no event/, { warrant: says({ scopeHash: none }), envelope: await sealed([], none) }],
    ["no such authority", "authority-pop", /not registered in the contract/, { authority: async () => null }],
    ["an authority registered under another name", "authority-label", /does NOT match its hash on chain/, { authority: async () => ({ ...auth, labelHash: salt }) }],
    ["a request that would expire after its notice date", "dates", /expired/, { warrant: says({ expiresAt: w.noticeAt + 1 }) }],
    ["a request past its expiry", "dates", /expired/, { now: async () => w.expiresAt + 1 }],
    ["another key epoch", "share", /no share for key epoch 9/, { warrant: says({ epoch: 9 }) }],
  ];
  const before = chain.txs.length;
  for (const [name, check, why, lie] of lies) {
    await lying(chain, lie, async () => {
      const rv = await reviewWarrant(g, id);
      assert.equal(rv.allOk, false, name);
      const failed = rv.checks.filter((c) => !c.ok);
      assert.ok(failed.some((c) => c.id === check && why.test(c.en)), `${name}: ${JSON.stringify(failed)}`);
      await assert.rejects(approveAndDeliver(g, id, silent), /refusing to approve warrant|expired at/, name);
    });
  }
  const transfers = g.transfers;
  g.transfers = { transferAt: async () => null, transfersOf: async () => [] };
  assert.ok((await reviewWarrant(g, id)).checks.some((c) => c.id === "event" && !c.ok && /no such transfer on chain/.test(c.en)));
  await assert.rejects(approveAndDeliver(g, id, silent), /refusing to approve warrant/);
  g.transfers = transfers;
  assert.equal(chain.txs.length, before, "nothing was voted, endorsed or delivered");
  await approveAndDeliver(g, id, silent);
  assert.deepEqual((await chain.warrant(id))!.approvals, [1]);
});

test("extension: a guardian does not vote for a date that is not later, after the notice date, or on a rejected warrant, whatever the network shows", async () => {
  const sc = await scenario();
  const { chain, id } = sc;
  const g = sc.ctxs[0]!;
  const req = await requestExtension(chain, sc.auth, id, { orderText: "a new order", noticeIn: 3600 });
  sc.instance.sealedDocuments[toHex(req.orderHash)] = req.orderDocument;
  const w = (await chain.warrant(id))!;
  const asked = (await chain.extensionRequest(id))!;
  assert.ok((await reviewWarrant(g, id)).extension!.allOk);
  const before = chain.txs.length;
  for (const [name, lie] of [
    ["a date that is not later", { extensionRequest: async () => ({ ...asked, newNoticeAt: w.noticeAt }) }],
    ["the notice date has passed", { now: async () => w.noticeAt }],
    ["a rejected warrant", { warrant: async () => ({ ...w, decision: "Rejected" as const }) }],
  ] as [string, Partial<Chain>][]) {
    await lying(chain, lie, async () => {
      assert.deepEqual((await reviewWarrant(g, id)).extension!.checks.filter((c) => !c.ok).map((c) => c.id), ["extension-date"], name);
      await assert.rejects(approveExtension(g, id, () => undefined, "from-reading"), /refusing to approve the extension of warrant 1: 1 check/, name);
    });
  }
  assert.equal(chain.txs.length, before);
});

test("delivery: after the vote, a warrant or an authority that is not field by field the one approved on this computer gets nothing", async () => {
  for (const checked of [false, true]) {
    const sc = await scenario({ checked });
    const { chain, id } = sc;
    const g = sc.ctxs[0]!;
    await approveAndDeliver(g, id, silent);
    await approveAndDeliver(sc.ctxs[1]!, id, silent);
    const w = (await chain.warrant(id))!;
    const auth = (await chain.authority(w.authority))!;
    const someone = createAuthority(`${sc.homes[0]!}-other`, "someone else");
    const before = chain.txs.length;
    const warrant = (change: Partial<Warrant>): Partial<Chain> => ({ warrant: async () => ({ ...w, ...change }), authority: async () => auth });
    for (const [name, lie, why] of [
      ["scope", warrant({ scopeHash: new Uint8Array(32) }), /another scope, authority, epoch or generation/],
      ["authority", warrant({ authority: someone.address }), /another scope, authority, epoch or generation/],
      ["epoch", warrant({ epoch: 9 }), /another scope, authority, epoch or generation/],
      ["generation", warrant({ generation: 9 }), /another scope, authority, epoch or generation/],
      ["the authority's key", { authority: async () => ({ ...auth, key: pointToBytes(someone.A) }) }, /keys that are not the ones of your review/],
      ["the authority's X25519 key", { authority: async () => ({ ...auth, x25519: someone.box.publicKey }) }, /keys that are not the ones of your review/],
    ] as [string, Partial<Chain>, RegExp][]) {
      await lying(chain, lie, async () => {
        await assert.rejects(deliverWarrant(g, id, () => undefined), why, `${name}, checked ${checked}`);
        // The command run again stops before it looks up any event of the scope.
        await assert.rejects(approveAndDeliver(g, id, silent), /refusing to act on warrant 1: the network now shows it with another scope/, `${name}, checked ${checked}`);
      });
    }
    await lying(chain, warrant({ approvals: [2, 3] }), () => assert.rejects(deliverWarrant(g, id, () => undefined), /you did not approve warrant 1/));

    // The transfer, read again at the delivery, is no longer the one of the scope.
    const transfers = g.transfers;
    const found = (await transfers.transferAt(sc.t1.event))!;
    for (const t of [null, { ...found, transfer: { ...found.transfer, rE: sc.t2.transfer.rE } }]) {
      g.transfers = { transferAt: async () => t, transfersOf: async () => [] };
      await assert.rejects(deliverWarrant(g, id, () => undefined), /refusing to deliver: the R_e of event/, `checked ${checked}`);
    }
    g.transfers = transfers;

    // A share of another epoch or generation on this computer (a restored backup) is not the one of this warrant.
    const share = loadShare(g.home, chain.contractId)!;
    saveShare(g.home, chain.contractId, { ...share, epoch: share.epoch + 1 });
    await assert.rejects(deliverWarrant(g, id, () => undefined), /no share for key epoch 1/);
    saveShare(g.home, chain.contractId, { ...share, generation: 2 });
    await assert.rejects(deliverWarrant(g, id, () => undefined), /the share on this computer is of generation 2/);
    saveShare(g.home, chain.contractId, share);

    assert.equal(chain.txs.length, before, "nothing was sent");
    await deliverWarrant(g, id, () => undefined);
    assert.ok((await chain.warrant(id))!.delivered.includes(1));
  }
});

test("the code a guardian types covers every field of the warrant its screen showed", async () => {
  const sc = await scenario();
  const g = sc.ctxs[0]!;
  const rv = await reviewWarrant(g, sc.id);
  const w = rv.warrant;
  const code = approvalCode(g, rv);
  const flipped = (b: Uint8Array) => b.map((x, i) => (i === 31 ? x ^ 1 : x));
  const other = createAuthority(`${sc.homes[0]!}-other`, "someone else").address;
  const changes: Record<string, Partial<Review>> = {
    "its number": { id: rv.id + 1 },
    "whether approving endorses the authority": { endorses: !rv.endorses },
    "this guardian's vote": { myVote: "approved" },
  };
  const fields: Partial<Warrant>[] = [
    { scopeHash: flipped(w.scopeHash) },
    { legalBasisHash: flipped(w.legalBasisHash) },
    { authority: other },
    { epoch: w.epoch + 1 },
    { generation: w.generation + 1 },
    { expiresAt: w.expiresAt + 1 },
    { noticeAt: w.noticeAt + 1 },
    { decision: "Approved" },
  ];
  for (const f of fields) changes[Object.keys(f)[0]!] = { warrant: { ...w, ...f } };
  assert.equal(approvalCode(g, { ...rv, warrant: { ...w } }), code);
  for (const [name, change] of Object.entries(changes)) assert.notEqual(approvalCode(g, { ...rv, ...change }), code, name);
});

test("a guardian whose X25519 key on the network and in the instance file is not its own is told so, and gets no context", async () => {
  const sc = await scenario();
  const g = sc.ctxs[0]!;
  const key = sc.auth.box.publicKey;
  const list = (await sc.chain.guardians()).map((x) => (x.index === 1 ? { ...x, x25519: key } : x));
  const instance = { ...sc.instance, guardians: sc.instance.guardians.map((x) => (x.index === 1 ? { ...x, x25519: `x25519:${toHex(key)}` } : x)) };
  await lying(sc.chain, { guardians: async () => list }, () =>
    assert.rejects(guardianContext({ home: g.home, identity: g.identity, instance, chain: sc.chain, transfers: sc.transfers }), /the x25519 key on chain for your address is not the one in your/),
  );
});

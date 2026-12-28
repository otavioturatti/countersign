/**
 * The run of npm run attacks: a fresh instance on the testnet, its honest path
 * (key ceremony, a warrant opened by two guardians, a trail published) and,
 * between those steps, every attack of plan.ts and checked-plan.ts as a transaction of its own
 * that the contract must refuse on chain (packages/chain/src/forced.ts).
 *
 * The scopes are synthetic transfers, as in npm run demo:pop: the contract
 * does not read the token, and npm run demo shows real ones. Keys are made
 * for this run in a temporary folder and deleted with it.
 * It plays the guardians, their shares included, so it lives with the guardian
 * command's own testnet runs: nothing under packages/tools/src but the demo's
 * dishonest guardian reads a share, and the record's checks need none.
 */

import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Asset, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  TESTNET,
  WarrantClient,
  addrVal,
  bundleVal,
  bytesVal,
  deployWarrant,
  explorerTx,
  forceFailure,
  fundWithFriendbot,
  grantManager,
  parseCard,
  parseInstance,
  rawRpc,
  registryKey,
  resultName,
  scopeVal,
  simulateTwin,
  structVal,
  twinOf,
  u32Val,
  u64Val,
  vecVal,
  warrantDataKey,
  warrantPins,
  type DeployedInstance,
  type ForcedCall,
  type InstanceFile,
} from "@warrant/chain";
import {
  MAX_ITEMS,
  be32,
  blindingScalar,
  bundleHash,
  concat,
  dealReshare,
  decodeScope,
  deliverPartial,
  deliveryCtx,
  deliveryProofToBytes,
  encodeBundle,
  instanceCtx,
  makePart,
  mul,
  networkId,
  openEnvelope,
  pointFromBytes,
  pointToBytes,
  reshareCardsHash,
  reshareInfo,
  scalarToBytes,
  scopeEnvelopeInfo,
  sealEnvelope,
  sealTo,
  secureScalar,
  toHex,
  x25519Keypair,
  type CheckedPart,
  type DeliveryItem,
  type ScopeItem,
} from "@warrant/core";

import { MemoryTransfers, syntheticTransfer } from "../../../chain/testing/memory.js";
import { createAuthority, openResult, openWarrant, publishTrail, registerAuthority, scopeFromTransfers, type AuthorityIdentity } from "../../../cli/src/authority-core.js";
import { deployProfile } from "../../../cli/src/profile.js";
import { approveAndDeliver, deliverWarrant, dkgStep, guardianContext, type GuardianContext } from "../../src/guardian.js";
import { initIdentity } from "../../src/identity.js";
import type { GuardianEvent } from "../../src/messages.js";
import { loadShare } from "../../src/secrets.js";
import { rogueBundle } from "../../../tools/src/demo/rogue.js";
import { currentVerifier, deployContract, ensureWasm, verifierHealthy, wasmBytes, REPO_ROOT } from "../../../tools/src/infra.js";
import type { Sink } from "../../../tools/src/ui.js";
import { ALL_ATTACKS } from "../../../tools/src/attacks/checked-plan.js";
import { errorCode, type Role } from "../../../tools/src/attacks/plan.js";
import { decodeCall, type AttackRecord, type HonestStep, type RecordedAttack } from "../../../tools/src/attacks/record.js";

const utf8 = (s: string) => new TextEncoder().encode(s);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const iso = (t: number) => new Date(t * 1000).toISOString().replace(".000Z", "Z");
/** Seconds from the opening of the attacked warrant to its notice date: about twice what the steps before it take. */
const NOTICE_IN = 660;
/** The same for the two checked warrants, opened later. */
const CHECKED_NOTICE_IN = 420;

/** The functions attacked that take no caller: anyone holding the data may call them. */
const NO_CALLER = new Set(["reveal_scope", "publish_delivery", "challenge_point"]);

/** Friendbot, asked again after a growing wait: other runs may be asking too. */
async function fund(address: string): Promise<"funded" | "existed"> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fundWithFriendbot(address);
    } catch (err) {
      if (attempt >= 6) throw err;
      await sleep(5000 * attempt);
    }
  }
}

export async function runAttacks(tmp: string, say: Sink): Promise<AttackRecord> {
  const honest: HonestStep[] = [];
  const attacks: RecordedAttack[] = [];

  /** Records a successful transaction of the honest path; returns its envelope. */
  async function done(who: string, what: string, hash: string): Promise<string> {
    const r = (await rawRpc("getTransaction", { hash })) as { status: string; ledger: number; createdAt: string; envelopeXdr: string; resultXdr: string };
    if (r.status !== "SUCCESS") throw new Error(`${what}: transaction ${hash} is ${r.status}`);
    const c = decodeCall(r.envelopeXdr);
    honest.push({ what, who, contract: c.contract, function: c.function, hash, ledger: r.ledger, at: iso(Number(r.createdAt)), envelope: r.envelopeXdr, resultXdr: r.resultXdr, result: resultName(r.resultXdr), link: explorerTx(hash) });
    say(`  ok       ${who}: ${what}`);
    return r.envelopeXdr;
  }

  // ------------------------------------------------------------ accounts and contracts
  say("1. A fresh instance: accounts, OpenZeppelin's registry and token, the Warrant contract");
  const issuer = Keypair.random();
  const outsider = Keypair.random();
  await fund(issuer.publicKey());
  await fund(outsider.publicKey());
  const homes = [1, 2, 3].map((i) => join(tmp, `guardian${i}`));
  const ids = [];
  for (const [i, h] of homes.entries()) ids.push((await initIdentity(h, { label: `attacks guardian ${i + 1}`, fund })).identity);
  const court = createAuthority(join(tmp, "court"), "Example Court, testnet fiction");
  const second = createAuthority(join(tmp, "second-court"), "Second Court, testnet fiction");
  await fund(court.address);
  await fund(second.address);
  const signers: Record<Role, Keypair> = { "guardian 1": ids[0]!.keypair, "guardian 2": ids[1]!.keypair, "guardian 3": ids[2]!.keypair, outsider, court: court.keypair, "second court": second.keypair };

  for (const role of ["registry", "token", "warrant"] as const) await ensureWasm(issuer, role);
  const verifier = currentVerifier();
  const health = await verifierHealthy(verifier);
  if (!health.ok) throw new Error(`the verifier ${verifier} is not usable (${health.why}): run npm run doctor -- --fix`);
  const me = issuer.publicKey();
  const registry = await deployContract(issuer, wasmBytes("registry").sha256, [addrVal(me), addrVal(me)], "deploy auditor registry");
  await done("issuer", "deploys OpenZeppelin's auditor registry", registry.tx);
  const compliance = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("policy"), val: xdr.ScVal.scvVoid() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("sac_passthrough"), val: nativeToScVal(false) }),
  ]);
  const token = await deployContract(issuer, wasmBytes("token").sha256, [addrVal(me), addrVal(Asset.native().contractId(TESTNET.passphrase)), addrVal(verifier), addrVal(registry.contractId), compliance], "deploy token");
  await done("issuer", "deploys OpenZeppelin's confidential token", token.tx);
  const cards = homes.map((h) => parseCard(readFileSync(join(h, "card.txt"), "utf8")));
  const wasmSha256 = wasmBytes("warrant").sha256;
  const d = await deployWarrant(issuer, { wasmHash: wasmSha256, registry: registry.contractId, auditorId: 0, cards, profile: deployProfile({ minNotice: "60", grace: "600" }), salt: randomBytes(32) });
  const contract = d.contractId;
  await done("issuer", "deploys the Warrant contract with three guardians", d.tx.hash);
  await done("issuer", "makes the Warrant contract a manager of the registry", (await grantManager(issuer, registry.contractId, contract)).hash);
  const chain = new WarrantClient(contract, d.tx.ledger);
  const inst = instanceCtx(networkId(TESTNET.passphrase), contract);
  const key = (name: string, ...args: xdr.ScVal[]) => warrantDataKey(contract, name, ...args);

  /** Sends the attack `id` with these arguments and records how the chain refused it. */
  async function attack(id: string, args: xdr.ScVal[], twin: xdr.SorobanTransactionData, reads: xdr.LedgerKey[] = []): Promise<void> {
    const p = ALL_ATTACKS.find((a) => a.id === id)!;
    const code = errorCode(p.error);
    const call: ForcedCall = { contract, method: p.fn, args, callerAuth: !NO_CALLER.has(p.fn) };
    const kp = signers[p.attacker];
    const f = await forceFailure(kp, call, twin, code, undefined, { reads });
    attacks.push({
      id,
      what: p.what,
      attacker: { role: p.attacker, address: kp.publicKey() },
      contract,
      function: p.fn,
      expected: { name: p.error, code },
      hash: f.hash,
      ledger: f.ledger,
      at: iso(f.at),
      envelope: f.envelope,
      resultXdr: f.resultXdr,
      result: f.result,
      onChain: { error: f.chain.error, code: f.chain.contractCode, diagnosticEvents: f.chain.events },
      simulation: { error: f.simulation.error, code: f.simulation.contractCode },
      link: explorerTx(f.hash),
    });
    say(`  REFUSED  ${p.what}\n           ${p.error} (${code})${f.chain.contractCode === null ? ", code from simulation only" : ", code read from the chain"}: ${explorerTx(f.hash)}`);
  }
  const callOf = (method: string, args: xdr.ScVal[], callerAuth = true): ForcedCall => ({ contract, method, args, callerAuth });
  const argsOf = (envelope: string) => xdr.TransactionEnvelope.fromXDR(envelope, "base64").v1().tx().operations()[0]!.body().invokeHostFunctionOp().hostFunction().invokeContract().args();

  // ------------------------------------------------------------ key ceremony
  say("\n2. The key ceremony, by the guardians' own code");
  const file: InstanceFile = {
    network: "testnet",
    networkPassphrase: TESTNET.passphrase,
    contract,
    note: "npm run attacks instance (testnet).",
    deployedLedger: d.tx.ledger,
    deployTx: d.tx.hash,
    wasmSha256,
    registry: registry.contractId,
    auditorId: 0,
    token: token.contractId,
    guardians: cards.map((c, i) => ({ index: i + 1, address: c.address, x25519: `x25519:${toHex(c.x25519)}`, label: `attacks guardian ${i + 1}` })),
    labels: { [court.address]: court.label, [second.address]: second.label },
    documents: {},
  };
  const instance = parseInstance(file, "npm run attacks") as DeployedInstance;
  const transfers = new MemoryTransfers();
  const ctxs: GuardianContext[] = [];
  for (const [i, identity] of ids.entries()) ctxs.push(await guardianContext({ home: homes[i]!, identity, instance, chain, transfers, pinnedWasm: warrantPins(REPO_ROOT).map((p) => p.sha256) }));
  const [g1, g2, g3] = ctxs as [GuardianContext, GuardianContext, GuardianContext];

  const step = async (c: GuardianContext): Promise<string | null> => {
    const o = await dkgStep(c);
    if (o.kind === "acted") return done(`guardian ${c.index}`, `key ceremony, ${o.step}`, o.tx.hash);
    if (o.kind === "complained") throw new Error(`guardian ${c.index} complained against guardian ${o.against}`);
    return null;
  };
  const round1 = (await step(g1))!;
  await attack("ceremony-repeat", argsOf(round1), twinOf(round1));
  const copied = argsOf(round1);
  copied[1] = addrVal(ids[2]!.address);
  await attack("ceremony-copy", copied, twinOf(round1), [key("Dealing", u32Val(1), u32Val(3))]);
  for (let round = 0; round < 12 && !(await chain.groupKey())?.inRegistry; round += 1) for (const c of ctxs) await step(c);
  for (const c of ctxs) await dkgStep(c); // each one stores its share
  const gk = await chain.groupKey();
  if (!gk?.inRegistry) throw new Error("the key ceremony did not finish");
  const K = pointFromBytes(gk.key);

  // ------------------------------------------------------------ warrant 1
  say("\n3. Warrant 1, attacked before its notice date");
  await done("court", "registers as an authority", (await registerAuthority(chain, court))!.hash);
  for (const g of [g1, g3]) await done(`guardian ${g.index}`, "endorses the court", (await chain.approveAuthority(g.identity.keypair, court.address)).hash);
  const named = syntheticTransfer(K, 425_000_000n);
  const other = syntheticTransfer(K, 990_000_000n);
  transfers.add(named);
  transfers.add(other);
  const open = async (auth: AuthorityIdentity, tx: Uint8Array, noticeIn: number, order: string) => {
    const w = await openWarrant(chain, auth, { items: await scopeFromTransfers(transfers, [{ txHash: tx }]), checked: false, legalText: order, noticeIn, expiresIn: noticeIn - 10 });
    instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
    return w;
  };
  const w1 = await open(court, named.event.txHash, NOTICE_IN, "Example Court, testnet fiction: order attacks/1");
  const opened1 = await done("court", `opens warrant ${w1.id}, for one transfer`, w1.tx.hash);
  const id1 = u32Val(w1.id);
  const sealed = decodeScope(openEnvelope(court.box, 3, await chain.envelope(w1.id), scopeEnvelopeInfo(inst, court.address, w1.legalHash, w1.scopeHash)));

  /** Guardian `c`'s partials for `scope`, and the call that commits them. */
  const shareOf = (c: GuardianContext) => loadShare(c.home, contract)!.share;
  const partials = (c: GuardianContext, id: number, scope: readonly ScopeItem[]): DeliveryItem[] =>
    scope.map((it) => {
      const p = deliverPartial(c.index, shareOf(c), pointFromBytes(it.rE), court.A, deliveryCtx(inst, id, it.event, it.rE));
      return { event: it.event, rE: it.rE, u: pointToBytes(p.U), v: pointToBytes(p.V), proof: deliveryProofToBytes(p.proof) };
    });
  const bundleBox = (c: GuardianContext, id: number, items: DeliveryItem[]) =>
    sealEnvelope([court.box.publicKey, ...c.guardians.map((g) => g.x25519)], encodeBundle(items), concat(utf8("WARRANT_BUNDLE_ENVELOPE_V1"), inst, be32(id), be32(c.index)));
  const deliverArgs = (c: GuardianContext, id: number, items: DeliveryItem[]) => [u32Val(id), addrVal(c.identity.address), bytesVal(bundleHash(id, c.index, items)), bytesVal(bundleBox(c, id, items))];

  const items1 = partials(g1, w1.id, sealed.items);
  const items3 = partials(g3, w1.id, sealed.items);
  const canVote = await simulateTwin(g1.identity.address, callOf("approve", [id1, addrVal(g1.identity.address)]));
  await attack("outsider-votes", [id1, addrVal(outsider.publicKey())], canVote);
  await attack("deliver-unapproved", deliverArgs(g1, w1.id, items1), canVote);
  const vote1 = await done("guardian 1", "approves warrant 1", (await chain.approve(g1.identity.keypair, w1.id)).hash);
  await attack("vote-twice", argsOf(vote1), twinOf(vote1));
  await done("guardian 2", "approves warrant 1", (await chain.approve(g2.identity.keypair, w1.id)).hash);
  const delivered1 = await done("guardian 1", "delivers its part of warrant 1", (await chain.deliver(g1.identity.keypair, w1.id, bundleHash(w1.id, 1, items1), bundleBox(g1, w1.id, items1))).hash);
  await attack("deliver-without-vote", deliverArgs(g3, w1.id, items3), twinOf(delivered1));
  await attack("deliver-twice", deliverArgs(g1, w1.id, partials(g1, w1.id, sealed.items)), twinOf(delivered1));
  const smuggled = await rogueBundle({ mode: "label", index: 2, share: shareOf(g2), authorityKey: court.A, instanceBytes: inst, warrant: w1.id, scope: sealed.items, transfers, smuggle: other });
  await done("guardian 2", "delivers its part of warrant 1, with an extra transfer hidden in the sealed box", (await chain.deliver(g2.identity.keypair, w1.id, bundleHash(w1.id, 2, smuggled), bundleBox(g2, w1.id, smuggled))).hash);
  const reveal = (items: readonly ScopeItem[], salt: Uint8Array) => [id1, scopeVal(items), bytesVal(salt)];
  const publish2 = (items: readonly DeliveryItem[]) => [id1, u32Val(2), bundleVal(items)];
  await attack("reveal-early", reveal(sealed.items, sealed.salt), twinOf(vote1));
  await attack("publish-early", publish2(smuggled), twinOf(vote1), [key("Scope", id1), key("Delivery", id1, u32Val(2))]);

  // ------------------------------------------------------------ courts
  say("\n4. Courts nobody vouched for");
  const stranger = argsOf(opened1);
  stranger[0] = addrVal(outsider.publicKey());
  const soon = (await chain.now()) + 600;
  stranger[4] = u64Val(soon);
  stranger[5] = u64Val(soon - 10);
  await attack("unknown-court", stranger, twinOf(opened1), [key("Authority", addrVal(outsider.publicKey()))]);
  await done("second court", "registers as an authority, endorsed by nobody", (await registerAuthority(chain, second))!.hash);
  const w2 = await open(second, other.event.txHash, 3600, "Second Court, testnet fiction: order attacks/2");
  await done("second court", `opens warrant ${w2.id}, which no guardian may approve before endorsing it`, w2.tx.hash);
  const id2 = u32Val(w2.id);
  await attack("unendorsed-court", [id2, addrVal(g1.identity.address)], twinOf(vote1), [key("Warrant", id2), key("Envelope", id2), key("Authority", addrVal(second.address))]);

  // ------------------------------------------------------------ checked warrants
  say("\n5. A warrant whose parts the contract checks, and one with a false point");
  const openChecked = async (client: WarrantClient, salt: Uint8Array, order: string) => {
    const items = await scopeFromTransfers(transfers, [{ txHash: named.event.txHash }]);
    const w = await openWarrant(client, court, { items, scopeSalt: salt, checked: true, legalText: order, noticeIn: CHECKED_NOTICE_IN, expiresIn: CHECKED_NOTICE_IN - 10 });
    instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
    return { ...w, items, salt };
  };
  const wc = await openChecked(chain, new Uint8Array(randomBytes(32)), "Example Court, testnet fiction: order attacks/3");
  await done("court", `opens warrant ${wc.id}, checked: the contract verifies each part when it is posted`, wc.tx.hash);
  const falseSalt = new Uint8Array(randomBytes(32));
  const falsePoint = pointToBytes(mul(blindingScalar(falseSalt, 0), pointFromBytes((await scopeFromTransfers(transfers, [{ txHash: other.event.txHash }]))[0]!.rE)));
  const lying = Object.create(chain, {
    openCheckedWarrant: { value: (signer: Keypair, a: Parameters<WarrantClient["openCheckedWarrant"]>[1]) => chain.openCheckedWarrant(signer, { ...a, points: [falsePoint, ...a.points.slice(1)] }) },
  }) as WarrantClient;
  const wf = await openChecked(lying, falseSalt, "Example Court, testnet fiction: order attacks/4");
  await done("court", `opens warrant ${wf.id}, checked, whose blinded point 0 stands for a transfer its scope does not name`, wf.tx.hash);
  for (const g of [g1, g3]) await done(`guardian ${g.index}`, `rejects warrant ${wf.id}`, (await chain.reject(g.identity.keypair, wf.id)).hash);
  for (const g of [g1, g2]) await done(`guardian ${g.index}`, `approves warrant ${wc.id}`, (await chain.approve(g.identity.keypair, wc.id)).hash);

  const idc = u32Val(wc.id);
  const points = (await chain.blindedPoints(wc.id))!;
  const last = MAX_ITEMS - 1;
  const part = (c: GuardianContext, slot: number, share = shareOf(c)) => makePart(c.index, share, points[slot]!, pointToBytes(court.A), inst, wc.id, slot);
  const partArgs = (c: GuardianContext, slot: number, p: CheckedPart) => [idc, addrVal(c.identity.address), u32Val(slot), bytesVal(p.u), bytesVal(p.v), bytesVal(p.proof)];
  for (let slot = last; slot >= 0; slot -= 1) await done("guardian 1", `posts part ${slot} of warrant ${wc.id}, accepted`, (await chain.deliverItem(g1.identity.keypair, wc.id, slot, part(g1, slot))).hash);
  await done("guardian 2", `posts part ${last} of warrant ${wc.id}, accepted`, (await chain.deliverItem(g2.identity.keypair, wc.id, last, part(g2, last))).hash);
  const right = part(g2, 0);
  const canPost = await simulateTwin(g2.identity.address, callOf("deliver_item", partArgs(g2, 0, right)));
  await attack("point-before-reveal", [idc, u32Val(0)], canPost, [key("Scope", idc)]);
  const altered = new Uint8Array(right.proof);
  altered[79] = altered[79]! ^ 1;
  await attack("part-altered-proof", partArgs(g2, 0, { ...right, proof: altered }), canPost);
  await attack("part-of-another-guardian", partArgs(g2, 0, (await chain.checkedDelivery(wc.id, 1))!.parts.find((p) => p.slot === 0)!), canPost);
  await attack("part-of-another-slot", partArgs(g2, 0, part(g2, 1)), canPost);
  await attack("part-of-another-share", partArgs(g2, 0, part(g2, 0, secureScalar())), canPost);
  await attack("part-repeated", partArgs(g2, last, part(g2, last)), canPost);
  await attack("part-without-vote", partArgs(g3, 0, part(g3, 0)), canPost);
  await attack("bundle-instead-of-parts", [idc, addrVal(g2.identity.address), bytesVal(new Uint8Array(randomBytes(32))), bytesVal(new Uint8Array(64))], canPost, [key("Delivery", idc, u32Val(2))]);
  if ((await chain.now()) >= wc.expiresAt) throw new Error("the run was too slow: the checked warrant expired before its attacks ended");

  while ((await chain.now()) < Math.max(wc.noticeAt, wf.noticeAt) + 6) await sleep(4000);
  for (const w of [wc, wf]) await done("court", `reveals the scope of warrant ${w.id}`, (await chain.revealScope(court.keypair, w.id, w.items, w.salt)).hash);
  await attack("part-after-reveal", partArgs(g2, 0, right), canPost);
  const point = async (id: number, valid: boolean, what: string) => {
    const r = await chain.challengePoint(outsider, id, 0);
    if (r.valid !== valid) throw new Error(`challenge_point on warrant ${id} says ${r.valid}`);
    await done("outsider", `has the contract recompute blinded point 0 of warrant ${id}: ${what}`, r.hash);
  };
  await point(wc.id, true, "it is the scope's");
  await point(wf.id, false, "false, recorded as a fault of the court");
  const kept = (await chain.checkedDelivery(wc.id, 2))!.parts.map((p) => p.slot);
  if (kept.join() !== String(last)) throw new Error("a refused part was kept");
  const faults = await chain.pointFaults(wf.id);
  if (faults.map((f) => f.slot).join() !== "0") throw new Error("the false point was not recorded");

  // ------------------------------------------------------------ the notice date
  say("\n6. Warrant 1 after its notice date");
  while ((await chain.now()) < w1.noticeAt + 6) await sleep(4000);
  const canReveal = await simulateTwin(court.address, callOf("reveal_scope", reveal(sealed.items, sealed.salt), false));
  await attack("scope-other-salt", reveal(sealed.items, new Uint8Array(randomBytes(32))), canReveal);
  const wrong = await scopeFromTransfers(transfers, [{ txHash: other.event.txHash }]);
  await attack("scope-other-transfer", reveal(wrong, sealed.salt), canReveal);
  await attack("scope-too-large", reveal(Array.from({ length: 9 }, (_, i) => ({ ...sealed.items[0]!, event: { ...sealed.items[0]!.event, eventIndex: i } })), sealed.salt), canReveal);
  await done("court", "reveals the scope of warrant 1", (await chain.revealScope(court.keypair, w1.id, sealed.items, sealed.salt)).hash);
  const canPublish = await simulateTwin(court.address, callOf("publish_delivery", publish2(smuggled), false));
  await attack("hide-smuggled-item", publish2(smuggled.slice(0, -1)), canPublish);
  for (const [i, t] of (await publishTrail(chain, court, w1.id)).entries()) await done("court", `publishes the delivery of guardian ${i + 1}${i === 1 ? ": the extra transfer is recorded and guardian 2 suspended" : ""}`, t.hash);
  const violations = await chain.violations(w1.id);
  if (violations.length !== 1 || violations[0]!.guardian !== 2) throw new Error("the smuggled item was not recorded");

  // ------------------------------------------------------------ the next warrant
  say("\n7. The next warrant: the suspended guardian is refused, the two others open it");
  const w3 = await open(court, named.event.txHash, 1800, "Example Court, testnet fiction: order attacks/5");
  await done("court", `opens warrant ${w3.id}`, w3.tx.hash);
  const id3 = u32Val(w3.id);
  await attack("suspended-votes", [id3, addrVal(g2.identity.address)], await simulateTwin(g1.identity.address, callOf("approve", [id3, addrVal(g1.identity.address)])));
  const sent: GuardianEvent[] = [];
  const emit = (e: GuardianEvent) => void sent.push(e);
  const flush = async (c: GuardianContext) => {
    for (const e of sent.splice(0)) {
      const hash = "link" in e ? /tx\/([0-9a-f]{64})/.exec(e.link ?? "")?.[1] : undefined;
      if (hash) await done(`guardian ${c.index}`, `${e.kind === "delivered" ? "delivers its part of" : "approves"} warrant ${w3.id}`, hash);
    }
  };
  for (const c of [g1, g3]) {
    await approveAndDeliver(c, w3.id, { waitSeconds: 0, emit, recordFromReading: true });
    await flush(c);
  }
  await deliverWarrant(g1, w3.id, emit);
  await flush(g1);
  const result = await openResult(chain, court, transfers, w3.id);
  const amount = result.events[0]!.amount;
  if (amount !== named.amount || !result.events[0]!.cTransferOk) throw new Error("the honest warrant did not open the right amount");
  say(`  ok       the court opens the transfer of warrant ${w3.id}: the amount is the sender's`);

  // ------------------------------------------------------------ replacing a guardian
  say("\n8. Replacing guardian 2");
  const newCards = [cards[0]!, { address: outsider.publicKey(), x25519: x25519Keypair().publicKey }, cards[2]!];
  const r = await chain.proposeReshare(g1.identity.keypair, newCards);
  await done("guardian 1", "proposes an outsider in the place of guardian 2", r.hash);
  const rid = u32Val(r.id);
  const voteArgs = [addrVal(g3.identity.address), rid, bytesVal(reshareCardsHash(r.id, newCards))];
  const canAgree = await simulateTwin(g3.identity.address, callOf("vote_reshare", voteArgs));
  await attack("seat-without-vote", [rid, addrVal(outsider.publicKey()), vecVal([u32Val(1), u32Val(3)]), bytesVal(new Uint8Array(randomBytes(48)))], canAgree);
  await done("guardian 3", "agrees to the replacement", (await chain.voteReshare(g3.identity.keypair, r.id, newCards)).hash);
  const dealing = (secret: bigint) => {
    const x = dealReshare(1, secret);
    const boxes = newCards.map((c, i) => structVal({ to: u32Val(i + 1), ciphertext: bytesVal(sealTo(c.x25519, scalarToBytes(x.subshares.get(i + 1)!), reshareInfo(inst, r.id, 2, 1, i + 1))) }));
    return [rid, addrVal(g1.identity.address), bytesVal(pointToBytes(x.b0)), bytesVal(pointToBytes(x.b1)), vecVal(boxes)];
  };
  await attack("deal-other-key", dealing(secureScalar()), await simulateTwin(g1.identity.address, callOf("post_reshare_dealing", dealing(shareOf(g1)))));

  // ------------------------------------------------------------ what is left on chain
  const end = await chain.groupKey();
  const reg = await registryKey(registry.contractId, 0);
  const guardians = await chain.guardians();
  const s1 = await chain.status(w1.id);
  const s3 = await chain.status(w3.id);
  const same = end !== null && reg !== null && toHex(end.key) === toHex(gk.key) && toHex(reg) === toHex(gk.key);
  if (!same) throw new Error("the group key changed during the run");
  if (guardians.map((g) => g.address).join() !== ids.map((i) => i.address).join()) throw new Error("the guardians changed during the run");
  return {
    version: 1,
    plan: "all",
    run: new Date().toISOString().slice(0, 19) + "Z",
    network: "testnet",
    note:
      "npm run attacks. Fresh accounts (Friendbot) and a fresh instance; every key was made for the run and deleted after it, and none is recorded. The transfers in the scopes are synthetic: the contract does not read the token. " +
      "onChain comes from the diagnostic events the testnet RPC returned for each failed transaction: the RPC node records them as it applies the ledger, and the ledger itself keeps only that the call trapped. " +
      "simulation is what the same call returned, authorization enforced, just before it was sent. The replacement of guardian 2 and its delivery of the checked warrant were left unfinished on purpose.",
    contract,
    wasmSha256,
    registry: registry.contractId,
    token: token.contractId,
    accounts: { issuer: me, ...(Object.fromEntries(Object.entries(signers).map(([k, v]) => [k, v.publicKey()])) as Record<Role, string>) },
    attacks,
    honest,
    after: {
      groupKey: toHex(gk.key),
      groupKeyUnchangedAndInRegistry: same,
      guardiansUnchanged: true,
      suspended: guardians.filter((g) => g.suspended).map((g) => g.index),
      warrants: [
        { id: w1.id, state: s1.state, approvals: s1.approvals, delivered: s1.delivered, violations: violations.map((v) => ({ guardian: v.guardian, kind: v.kind })) },
        { id: wc.id, checked: true, partsKept: { "1": MAX_ITEMS, "2": kept.length } },
        { id: wf.id, checked: true, state: (await chain.status(wf.id)).state, falsePoints: faults.map((f) => f.slot) },
        { id: w3.id, state: s3.state, approvals: s3.approvals, delivered: s3.delivered, openedTheRightAmount: true },
      ],
    },
  };
}


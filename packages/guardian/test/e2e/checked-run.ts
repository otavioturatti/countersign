/**
 * npm run checked-run: checked deliveries on the Stellar testnet, with a fresh
 * instance and real confidential transfers (about 20 minutes; the guardians',
 * the authority's and verify's commands are each their own process).
 *
 *   Alice sends Bob two transfers, and a third one no warrant names. The
 *   authority opens warrant 1 over the two, with eight blinded points, and
 *   warrant 2 over the first one with a false point: slot 0 stands for the
 *   third transfer. Guardians 1 and 2 review warrant 2, see the false point,
 *   and reject it. Both approve warrant 1. Guardian 1 delivers its eight
 *   parts, from the last slot to the first. Guardian 2's command is stopped
 *   after three, before the slots of the transfers, so nothing opens yet; then wrong parts are
 *   sent in its name, each refused by the contract in a transaction of its
 *   own (packages/tools/src/attacks/checked-plan.ts); then its command goes on
 *   from the fourth part. The authority opens both amounts. At the notice date the
 *   scopes are revealed and an outsider has the contract recompute points of
 *   both warrants: the false one is recorded. npm run verify checks it all.
 *
 * It takes no option but --help; two environment variables change what it keeps.
 * With WARRANT_WRITE_EVIDENCE=1 it writes reference/checked.json (the instance
 * file), reference/checked-snapshot.json and
 * contracts/warrant/evidence/testnet-checked-<date>.json, .log and -evidence.json.
 * Otherwise everything stays in the run's folder, which holds the test keys
 * (WARRANT_RUN_DIR places it elsewhere).
 *
 *   npm run attacks -- --check <the record>        the record against itself, no network
 *   npm run verify -- --attacks <the record>       each transaction on the testnet (--history: in the archives too)
 *   npm run verify -- --instance reference/checked.json
 */

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Asset, Keypair, Operation, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  RpcTransferLookup,
  TESTNET,
  WarrantClient,
  addrVal,
  bytesVal,
  deployWarrant,
  explorerTx,
  forceFailure,
  fundWithFriendbot,
  grantManager,
  invokeContract,
  ledgerTime,
  loadInstance,
  parseCard,
  parseInstance,
  rawRpc,
  registryKey,
  resultName,
  saveInstance,
  simulateTwin,
  submitClassic,
  u32Val,
  waitForTx,
  warrantDataKey,
  type DeployedInstance,
  type ForcedCall,
  type InstanceFile,
} from "@warrant/chain";
import { MAX_ITEMS, blindingScalar, fromHex, instanceCtx, makePart, mul, networkId, pointToBytes as corePoint, secureScalar, toHex, type CheckedPart } from "@warrant/core";
import { H, pointToBytes, scalarMul } from "@warrant/confidential-token-sdk";

import { loadAuthority, openResult, openWarrant, recordOpened, scopeFromTransfers } from "../../../cli/src/authority-core.js";
import { CHECKED_REFUSALS } from "../../../tools/src/attacks/checked-plan.js";
import { errorCode, type Role } from "../../../tools/src/attacks/plan.js";
import { decodeCall, type AttackRecord, type HonestStep, type RecordedAttack } from "../../../tools/src/attacks/record.js";
import { collect } from "../../../tools/src/collect.js";
import { DEMO_PROFILE } from "../../../tools/src/demo/profile.js";
import { closeProvers, deposit, engine, merge, register, sdkClient, transfer, wallet } from "../../../tools/src/demo/wallets.js";
import { evidenceFromOpening } from "../../../tools/src/evidence.js";
import { currentVerifier, deployContract, ensureWasm, wasmBytes } from "../../../tools/src/infra.js";
import { LiveReader, infoOf } from "../../../tools/src/live.js";
import { toJsonText } from "../../../tools/src/snapshot.js";
import { commandLine } from "../../../tools/src/usage.js";
import { loadIdentity } from "../../src/identity.js";
import { loadShare } from "../../src/secrets.js";
import { ROOT, Run } from "./pop-stack.js";

const AUTHORITY = "Example Court (testnet fiction)";
const LEGAL = "Example Court (testnet fiction), order 0201/2026: disclose the amounts of the two transfers named in the sealed scope. Test only, not a real order.";
const XLM = 10_000_000n;
const AMOUNTS = [125_000_000n, 72_500_000n, 310_000_000n] as const;
const NOTICE = 14 * 60;

// Before anything else: --help and a mistyped option must not start the run.
commandLine(import.meta.url, "checked-run");

const run = new Run("checked", process.env.WARRANT_RUN_DIR ? { dir: process.env.WARRANT_RUN_DIR } : {});
const started = Date.now();
const env = { WARRANT_KEYSTORE: "off" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const iso = (t: number) => new Date(t * 1000).toISOString().replace(".000Z", "Z");
const guardian = (i: number, args: string[]) => run.run("guardian", `g${i}`, args, env);
const authority = (args: string[]) => run.run("authority", "authority", args, env);

async function until(t: number, what: string): Promise<void> {
  for (let said = false; ; said = true) {
    const now = await ledgerTime();
    if (now >= t) return;
    if (!said) run.log(`waiting ${t - now} s for ${what}`);
    await sleep(Math.min(15, t - now + 1) * 1000);
  }
}

// 1. Accounts, registry, token, the instance and its key.
const issuer = Keypair.random();
const outsider = Keypair.random();
const [alice, bob] = [Keypair.random(), Keypair.random()] as const;
const me = issuer.publicKey();
await fundWithFriendbot(me);
await Promise.all([1, 2, 3].map((i) => guardian(i, ["init", "--label", `checked run guardian ${i}`])));
await authority(["init", "--label", AUTHORITY]);
await submitClassic(issuer, [alice, bob, outsider].map((k) => Operation.createAccount({ destination: k.publicKey(), startingBalance: "300" })), "create accounts");
const verifier = currentVerifier(run.dir);
for (const role of ["registry", "token", "warrant"] as const) {
  const w = await ensureWasm(issuer, role);
  if (w.tx) run.tx("issuer", `${role} wasm ${w.action}`, w.tx);
}
const registry = await deployContract(issuer, wasmBytes("registry").sha256, [addrVal(me), addrVal(me)], "deploy auditor registry");
run.tx("issuer", `auditor registry deployed: ${registry.contractId}`, registry.tx);
const compliance = xdr.ScVal.scvMap([
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("policy"), val: xdr.ScVal.scvVoid() }),
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("sac_passthrough"), val: nativeToScVal(false) }),
]);
const token = await deployContract(issuer, wasmBytes("token").sha256, [addrVal(me), addrVal(Asset.native().contractId(TESTNET.passphrase)), addrVal(verifier), addrVal(registry.contractId), compliance], "deploy confidential token");
run.tx("issuer", `confidential token deployed: ${token.contractId}`, token.tx);
// The key the ceremony replaces: nobody keeps it.
const old = scalarMul(BigInt(`0x${randomBytes(30).toString("hex")}`), H);
run.tx("issuer", "auditor id 0 registered, before the guardians", (await invokeContract(issuer, registry.contractId, "register_key", [u32Val(0), bytesVal(pointToBytes(old)), addrVal(me)])).hash);
const cards = [1, 2, 3].map((i) => parseCard(readFileSync(join(run.home(`g${i}`), "card.txt"), "utf8")));
const wasmSha256 = wasmBytes("warrant").sha256;
const deployed = await deployWarrant(issuer, { wasmHash: wasmSha256, registry: registry.contractId, auditorId: 0, cards, profile: DEMO_PROFILE, salt: randomBytes(32) });
const contract = deployed.contractId;
run.tx("issuer", `the instance deployed: ${contract}`, deployed.tx.hash);
const grant = await grantManager(issuer, registry.contractId, contract);
run.tx("issuer", "the instance is a manager of the registry", grant.hash);
saveInstance(run.instance, {
  network: "testnet",
  networkPassphrase: TESTNET.passphrase,
  contract,
  note: "Instance of npm run checked-run (testnet): checked deliveries. Test guardians, not real ones.",
  deployedLedger: deployed.tx.ledger,
  deployTx: deployed.tx.hash,
  grantTx: grant.hash,
  wasmSha256,
  registry: registry.contractId,
  auditorId: 0,
  token: token.contractId,
  guardians: cards.map((c, i) => ({ index: i + 1, address: c.address, x25519: `x25519:${toHex(c.x25519)}`, label: c.label ?? `guardian ${i + 1}` })),
} satisfies InstanceFile);
await Promise.all([1, 2, 3].map((i) => guardian(i, ["next", "--wait", "15m"])));
const chain = new WarrantClient(contract, deployed.tx.ledger);
const gk = (await chain.groupKey())!;
if (!gk.inRegistry) run.tx("issuer", "finalize_key", (await chain.finalizeKey(issuer, gk.epoch)).hash);
assert.equal(toHex((await registryKey(registry.contractId, 0))!), toHex(gk.key), "the registry's key is the guardians'");
assert.equal(await chain.supportsChecked(), true);
await authority(["register", "--record"]);

// 2. Three real confidential transfers from Alice to Bob.
const client = sdkClient({ token: token.contractId, verifier, registry: registry.contractId });
const w = { alice: wallet("alice", alice, token.contractId), bob: wallet("bob", bob, token.contractId) };
const engines = new Map(Object.values(w).map((x) => [x.name, engine(client, x, token.ledger, run.dir)] as const));
await Promise.all(
  Object.values(w).map(async (x) => {
    run.tx(x.name, "registered under auditor id 0", (await register(client, x, 0)).hash);
    run.tx(x.name, "deposit", await deposit(client, x, 100n * XLM));
    run.tx(x.name, "merge", await merge(client, x));
  }),
);
const sent: { tx: string; ledger: number }[] = [];
for (const [i, amount] of AMOUNTS.entries()) {
  const r = await transfer(client, w.alice, engines.get("alice")!, w.bob, amount);
  const { ledger } = await waitForTx(r.hash);
  sent.push({ tx: r.hash, ledger });
  run.tx("alice", `confidential transfer ${i + 1} to bob${i === 2 ? ", which no warrant names" : ""}`, r.hash);
}
await closeProvers();

// 3. Warrant 1 by the authority's command (checked is its default here), and warrant 2 with a false point.
const legal = join(run.dir, "order.txt");
writeFileSync(legal, LEGAL);
const said = await authority(["open", "--tx", sent[0]!.tx, "--tx", sent[1]!.tx, "--legal-file", legal, "--notice", `${NOTICE}s`, "--expires", `${NOTICE - 60}s`, "--record"]);
assert.match(said, /checked warrant: the contract verifies each guardian's part/);
const auth = loadAuthority(run.home("authority"))!;
const inst = () => loadInstance(run.instance) as DeployedInstance;
const transfers = new RpcTransferLookup(token.contractId);
const other = (await transfers.transfersOf(fromHex(sent[2]!.tx)))[0]!;
const falseSalt = new Uint8Array(randomBytes(32));
const falsePoint = corePoint(mul(blindingScalar(falseSalt, 0), other.transfer.rE));
const lying: WarrantClient = Object.create(chain, {
  openCheckedWarrant: { value: (signer: Keypair, a: Parameters<WarrantClient["openCheckedWarrant"]>[1]) => chain.openCheckedWarrant(signer, { ...a, points: [falsePoint, ...a.points.slice(1)] }) },
}) as WarrantClient;
const falseItems = await scopeFromTransfers(transfers, [{ txHash: fromHex(sent[0]!.tx) }]);
const second = await openWarrant(lying, auth, { items: falseItems, scopeSalt: falseSalt, legalText: LEGAL, noticeIn: NOTICE, expiresIn: NOTICE - 60 });
run.tx("authority", `warrant ${second.id} opened: its blinded point 0 stands for transfer 3, which its scope does not name`, second.tx.hash);
saveInstance(run.instance, recordOpened(inst().file, auth, second));
assert.equal(second.id, 2);

// 4. The guardians' review catches the false point; approve refuses; two rejections.
const badReview = await run.start("guardian", "g1", ["review", "2"], { env }).done;
assert.notEqual(badReview.code, 0);
assert.match(badReview.text, /blinded points: 1 of 8 do NOT match the sealed scope/);
const badApprove = await run.start("guardian", "g1", ["approve", "2", "--confirm", "00000000"], { env }).done;
assert.notEqual(badApprove.code, 0);
await Promise.all([1, 2].map((i) => guardian(i, ["reject", "2"])));
assert.equal((await chain.status(2)).state, "Rejected");

// 5. Warrant 1: both approve; guardian 1 delivers; guardian 2 is stopped after three parts.
const codes: string[] = [];
let goodReview = "";
for (const i of [1, 2]) {
  goodReview = await guardian(i, ["review", "1"]);
  assert.match(goodReview, /blinded points: the 8 the authority published are the ones of this scope/);
  codes.push(/approve \d+ --confirm ([0-9a-f]{8})/.exec(goodReview)![1]!);
}
const one = run.start("guardian", "g1", ["approve", "1", "--wait", "5m", "--confirm", codes[0]!], { env });
const two = run.start("guardian", "g2", ["approve", "1", "--wait", "5m", "--confirm", codes[1]!], {
  env,
  onLine: (l, child) => {
    if (/part 3 of 8 checked/.test(l)) child.kill();
  },
});
await two.done;
const first = await one.done;
assert.equal(first.code, 0, first.text);
assert.match(first.text, /part 8 of 8 checked and accepted by the contract/);
await sleep(15_000); // a part guardian 2 sent just before it was stopped may still land
const before = (await chain.checkedDelivery(1, 2))!;
run.log(`guardian 2 was stopped with ${before.parts.length} of ${MAX_ITEMS} parts on chain`);
assert.ok(before.parts.length >= 3 && before.parts.length < MAX_ITEMS - 2);
assert.equal(before.parts.at(-1)!.slot, MAX_ITEMS - 1);
assert.deepEqual((await chain.status(1)).partial, [2], "the contract itself lists the delivery that stopped halfway");
await assert.rejects(openResult(chain, auth, transfers, 1), /need 2 valid deliveries, have 1/, "the slots of the transfers come last");
run.log("the contract lists guardian 2 as partial; the authority cannot open either transfer yet");

// 6. Wrong parts, each refused on chain.
const identity = (i: number) => loadIdentity(run.home(`g${i}`))!;
const shareOf = (i: number) => loadShare(run.home(`g${i}`), contract)!.share;
const signers: Partial<Record<Role, Keypair>> = { "guardian 1": identity(1).keypair, "guardian 2": identity(2).keypair, "guardian 3": identity(3).keypair, outsider };
const instance = instanceCtx(networkId(TESTNET.passphrase), contract);
const points = (await chain.blindedPoints(1))!;
const A = corePoint(auth.A);
const last = MAX_ITEMS - 1; // the slot a guardian posts first
const slot = 0; // the slot it posts last: guardian 2 has not given it yet
const part = (g: number, s: number, share = shareOf(g)) => makePart(g, share, points[s]!, A, instance, 1, s);
const args = (g: number, s: number, p: CheckedPart) => [u32Val(1), addrVal(identity(g).address), u32Val(s), bytesVal(p.u), bytesVal(p.v), bytesVal(p.proof)];
const right = part(2, slot);
const twin = await simulateTwin(identity(2).address, { contract, method: "deliver_item", args: args(2, slot, right), callerAuth: true });
const refusals: RecordedAttack[] = [];
async function refuse(id: string, callArgs: xdr.ScVal[], reads: xdr.LedgerKey[] = []): Promise<void> {
  const p = CHECKED_REFUSALS.find((x) => x.id === id)!;
  const code = errorCode(p.error);
  const call: ForcedCall = { contract, method: p.fn, args: callArgs, callerAuth: p.fn !== "challenge_point" };
  const kp = signers[p.attacker]!;
  const f = await forceFailure(kp, call, twin, code, undefined, { reads });
  refusals.push({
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
  run.log(`REFUSED on chain with ${p.error} (${code}): ${p.what} ${explorerTx(f.hash)}`);
}
const dataKey = (name: string, ...a: xdr.ScVal[]) => warrantDataKey(contract, name, ...a);
await refuse("point-before-reveal", [u32Val(1), u32Val(0)], [dataKey("Scope", u32Val(1))]);
const altered = new Uint8Array(right.proof);
altered[79] = altered[79]! ^ 1;
await refuse("part-altered-proof", args(2, slot, { ...right, proof: altered }));
await refuse("part-of-another-guardian", args(2, slot, (await chain.checkedDelivery(1, 1))!.parts.find((p) => p.slot === slot)!));
await refuse("part-of-another-slot", args(2, slot, part(2, slot + 1)));
await refuse("part-of-another-share", args(2, slot, part(2, slot, secureScalar())));
await refuse("part-repeated", args(2, last, part(2, last)));
await refuse("part-without-vote", args(3, slot, part(3, slot)));
await refuse("bundle-instead-of-parts", [u32Val(1), addrVal(identity(2).address), bytesVal(new Uint8Array(randomBytes(32))), bytesVal(new Uint8Array(64))], [dataKey("Delivery", u32Val(1), u32Val(2))]);
assert.equal((await chain.checkedDelivery(1, 2))!.parts.length, before.parts.length, "the contract kept no refused part");

// 7. Guardian 2's command goes on where it was stopped; the authority opens the two amounts.
const resumed = await guardian(2, ["next"]);
assert.match(resumed, new RegExp(`part ${before.parts.length + 1} of 8 checked and accepted`));
assert.match(resumed, /delivery recorded: warrant 1/);
assert.deepEqual((await chain.warrant(1))!.delivered, [1, 2]);
const result = await authority(["result", "1"]);
assert.equal((result.match(/^OPENED transfer/gm) ?? []).length, 2);
const opened = await openResult(chain, auth, transfers, 1);
assert.deepEqual(opened.events.map((e) => e.amount), [AMOUNTS[0], AMOUNTS[1]], "the amounts Alice sent");
assert.ok(opened.events.every((e) => e.cTransferOk && e.channelsAgree));
const evidence = evidenceFromOpening(contract, 1, opened.events[0]!, {});
const evidenceFile = join(run.dir, "evidence.json");
writeFileSync(evidenceFile, `${JSON.stringify(evidence, null, 2)}\n`);

// 8. The notice date: scopes revealed, and points recomputed by the contract for an outsider.
await until(Math.max((await chain.warrant(1))!.noticeAt, second.noticeAt) + 1, "the notice date of both warrants");
await authority(["publish", "1", "--record"]);
run.tx("authority", "scope of warrant 2 revealed (rejected, revealed for its false point)", (await chain.revealScope(auth.keypair, 2, falseItems, falseSalt)).hash);
const challenged: { warrant: number; slot: number; valid: boolean; tx: string }[] = [];
for (const [id, s, want] of [[1, 0, true], [1, last, true], [2, 0, false], [2, 1, true]] as const) {
  const r = await chain.challengePoint(outsider, id, s);
  assert.equal(r.valid, want);
  challenged.push({ warrant: id, slot: s, valid: r.valid, tx: r.hash });
  run.tx("outsider", `challenge_point, warrant ${id}, slot ${s}: ${r.valid ? "the point is the scope's" : "NOT the scope's point, recorded"}`, r.hash);
}
assert.deepEqual((await chain.pointFaults(2)).map((f) => [f.slot, f.guardians]), [[0, []]]);

// 9. The public check: live, the evidence package, and from the snapshot.
await sleep(10_000);
const live = await run.run("verify", "anyone", ["--instance", run.instance], env);
assert.match(live, /the 8 blinded points, recomputed here from the revealed salt and scope, are the published ones: 2 for the transfers named, 6 that stand for none/);
assert.equal((live.match(/WARN REFUSED PART: guardian [23], warrant 1/g) ?? []).length, 5, "the refused parts, from the failed transactions");
assert.match(live, /VIOLATION of the authority: blinded point 0 .*recorded by the contract; no guardian gave a part for it/);
const accepted = await run.run("verify", "anyone", ["--instance", run.instance, "--evidence", evidenceFile], env);
assert.match(accepted, /ACCEPTED/);
const info = infoOf(parseInstance(JSON.parse(readFileSync(run.instance, "utf8")), run.instance) as DeployedInstance);
const snapshot = join(run.dir, "checked-snapshot.json");
writeFileSync(snapshot, toJsonText(await collect(new LiveReader(info), info)));
const offline = await run.run("verify", "anyone", ["--snapshot", snapshot], env);

// 10. The record: every contract call of the run, signed envelope included.
const honest: HonestStep[] = [];
// A wasm upload is no contract call: it goes in a list of its own (empty when the network already had the code).
const uploads: { what: string; hash: string; ledger: number; at: string; result: string; link: string }[] = [];
for (const t of run.txs) {
  const r = (await rawRpc("getTransaction", { hash: t.hash })) as { status: string; ledger: number; createdAt: string; envelopeXdr: string; resultXdr: string };
  if (r.status !== "SUCCESS") throw new Error(`${t.what}: transaction ${t.hash} is ${r.status}`);
  if (/ wasm (uploaded|restored)$/.test(t.what)) {
    uploads.push({ what: t.what, hash: t.hash, ledger: r.ledger, at: iso(Number(r.createdAt)), result: resultName(r.resultXdr), link: explorerTx(t.hash) });
    continue;
  }
  const c = decodeCall(r.envelopeXdr);
  honest.push({ what: t.what, who: t.who, contract: c.contract, function: c.function, hash: t.hash, ledger: r.ledger, at: iso(Number(r.createdAt)), envelope: r.envelopeXdr, resultXdr: r.resultXdr, result: resultName(r.resultXdr), link: explorerTx(t.hash) });
}
const facts = await run.facts();
const pick = (text: string, re: RegExp) => text.split("\n").filter((l) => re.test(l)).map((l) => l.trim().split(run.dir).join("<run>"));
const costOf = (fn: string, ids?: Set<string>) => {
  const rows = honest.filter((h) => h.contract === contract && h.function === fn && (!ids || ids.has(h.hash))).map((h) => facts.find((f) => f.hash === h.hash)!);
  const fees = rows.map((f) => Number(f.feeCharged));
  return { function: fn, transactions: rows.length, stroops: fees.reduce((a, b) => a + b, 0), smallest: Math.min(...fees), largest: Math.max(...fees), instructions: Math.max(...rows.map((f) => Number(f.instructions))) };
};
const date = new Date(started).toISOString().slice(0, 10);
const name = `testnet-checked-${["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"][new Date(started).getUTCMonth()]}${date.slice(8)}`;
const record: AttackRecord & Record<string, unknown> = {
  version: 1,
  plan: "checked",
  run: new Date(started).toISOString().slice(0, 19) + "Z",
  network: "testnet",
  note:
    "npm run checked-run. Fresh accounts and a fresh instance; every key was made for the run, and none is recorded. " +
    "onChain comes from the diagnostic events the testnet RPC returned for each failed transaction: the RPC node records them as it applies the ledger, and the ledger itself keeps only that the call trapped. " +
    "simulation is what the same call returned, authorization enforced, just before it was sent.",
  contract,
  wasmSha256,
  registry: registry.contractId,
  token: token.contractId,
  accounts: { issuer: me, "guardian 1": cards[0]!.address, "guardian 2": cards[1]!.address, "guardian 3": cards[2]!.address, outsider: outsider.publicKey(), court: auth.address, "second court": auth.address },
  uploads,
  attacks: refusals,
  honest,
  after: {
    warrants: { "1": "two transfers, approved by guardians 1 and 2, sixteen parts accepted, both amounts opened, scope revealed", "2": "blinded point 0 false: review FAIL, rejected by guardians 1 and 2, scope revealed, the fault recorded by challenge_point" },
    partsOnChainWhenGuardian2WasStopped: before.parts.length,
    amountsOpened: opened.events.map((e) => e.amount.toString()),
    challenged,
  },
  seconds: Math.round((Date.now() - started) / 1000),
  transfers: sent,
  costs: ["open_checked_warrant", "approve", "deliver_item", "reveal_scope", "challenge_point"].map((f) => costOf(f)),
  review: pick(goodReview, /blinded points|sealed scope/),
  refusedReview: pick(badReview.text, /blinded points|FAIL/),
  refusedApprove: pick(badApprove.text, /refus/i),
  verify: pick(live, /blinded point|parts|facts checked/),
  verifyEvidence: pick(accepted, /ACCEPTED|accepted part/),
  verifyOffline: pick(offline, /facts checked/),
  transactions: facts,
  processes: run.procs,
};
const write = process.env.WARRANT_WRITE_EVIDENCE === "1";
const where = run.writeEvidence(name, record, write);
copyFileSync(evidenceFile, join(where, `${name}-evidence.json`));
if (write) {
  mkdirSync(join(ROOT, "reference"), { recursive: true });
  copyFileSync(run.instance, join(ROOT, "reference", "checked.json"));
  copyFileSync(snapshot, join(ROOT, "reference", "checked-snapshot.json"));
}
run.log(`done in ${String(record.seconds)} s; instance ${contract}, token ${token.contractId}`);

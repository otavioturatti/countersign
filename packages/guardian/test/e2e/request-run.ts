/**
 * npm run request-run: a request by account and period on the Stellar testnet,
 * from the transfers to the public check, with a fresh instance (about 22 minutes;
 * every guardian, authority and verify command is its own process).
 *
 *   Alice makes a transfer before the period; inside it she sends 7 to Bob and
 *   receives 2 from him, while Carol sends 2 to Bob; after it Alice sends one
 *   more. The authority asks for Alice and the period: 9 transfers, so 2
 *   warrants bound to one statement. Then an authority that leaves one
 *   transfer out opens a third warrant: the guardian's review fails and
 *   approve refuses, and two guardians reject it. Guardians 1 and 2 review,
 *   approve and deliver both parts, the authority opens the nine amounts, and
 *   at the notice date publishes scopes, deliveries and order texts. npm run
 *   verify then checks the request, live, with the statement in hand and from
 *   the recorded snapshot.
 *
 * It takes no option but --help; two environment variables change what it keeps.
 * With WARRANT_WRITE_EVIDENCE=1 it writes the record: reference/request.json
 * (the instance file), reference/request-snapshot.json, the token's event
 * archive and contracts/warrant/evidence/testnet-request-<date>.json and .log.
 * Otherwise everything stays in the run's folder. The accounts, the guardians'
 * shares and the wallets are made for the run and stay in that folder, which
 * WARRANT_RUN_DIR can place elsewhere.
 */

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Asset, Keypair, Operation, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { TESTNET, WarrantClient, addrVal, bytesVal, deployWarrant, fundWithFriendbot, grantManager, invokeContract, ledgerTime, loadInstance, parseCard, parseInstance, readAccountTransfers, registryKey, saveInstance, submitClassic, u32Val, waitForTx, type DeployedInstance, type InstanceFile } from "@warrant/chain";
import { renderStatement, statementIn, toHex, utcText } from "@warrant/core";
import { H, pointToBytes, scalarMul } from "@warrant/confidential-token-sdk";

import { loadAuthority, recordOpened } from "../../../cli/src/authority-core.js";
import { openRequest, prepareRequest } from "../../../cli/src/request.js";
import { collect } from "../../../tools/src/collect.js";
import { DEMO_PROFILE } from "../../../tools/src/demo/profile.js";
import { closeProvers, deposit, engine, merge, register, sdkClient, transfer, wallet, type Wallet } from "../../../tools/src/demo/wallets.js";
import { currentVerifier, deployContract, ensureWasm, wasmBytes } from "../../../tools/src/infra.js";
import { LiveReader, infoOf } from "../../../tools/src/live.js";
import { toJsonText } from "../../../tools/src/snapshot.js";
import { commandLine } from "../../../tools/src/usage.js";
import { ROOT, Run } from "./pop-stack.js";

const AUTHORITY = "Example Court (testnet fiction)";
const LEGAL = "Example Court (testnet fiction), order 0101/2026: disclose the amounts of every confidential transfer that the account below sent or received in the period below. Test only, not a real order.";
const XLM = 10_000_000n;
const NOTICE = 15 * 60;

// Before anything else: --help and a mistyped option must not start the run.
commandLine(import.meta.url, "request-run");

const run = new Run("request", process.env.WARRANT_RUN_DIR ? { dir: process.env.WARRANT_RUN_DIR } : {});
const started = Date.now();
const env = { WARRANT_KEYSTORE: "off" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(t: number, what: string): Promise<void> {
  for (let said = false; ; said = true) {
    const now = await ledgerTime();
    if (now >= t) return;
    if (!said) run.log(`waiting ${t - now} s for ${what}`);
    await sleep(Math.min(15, t - now + 1) * 1000);
  }
}

/** A command that must fail, and its output. */
async function refused(script: "guardian", who: string, args: string[]): Promise<string> {
  const r = await run.start(script, who, args, { env }).done;
  assert.notEqual(r.code, 0, `[${who}] ${args.join(" ")} was expected to refuse`);
  return r.text;
}
const guardian = (i: number, args: string[]) => run.run("guardian", `g${i}`, args, env);
const authority = (args: string[]) => run.run("authority", "authority", args, env);

// 1. Accounts, registry, token, the Warrant instance and its key.
const issuer = Keypair.random();
const [alice, bob, carol] = [Keypair.random(), Keypair.random(), Keypair.random()] as const;
const me = issuer.publicKey();
await fundWithFriendbot(me);
await Promise.all([1, 2, 3].map((i) => guardian(i, ["init", "--label", `request run guardian ${i}`])));
await authority(["init", "--label", AUTHORITY]);
const accounts = await submitClassic(issuer, [alice, bob, carol].map((k) => Operation.createAccount({ destination: k.publicKey(), startingBalance: "300" })), "create accounts");
run.tx("issuer", "accounts of Alice, Bob and Carol", accounts.hash);
const verifier = currentVerifier(run.dir);
for (const role of ["registry", "token", "warrant"] as const) await ensureWasm(issuer, role);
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
const deployed = await deployWarrant(issuer, { wasmHash: wasmBytes("warrant").sha256, registry: registry.contractId, auditorId: 0, cards, profile: DEMO_PROFILE, salt: randomBytes(32) });
run.tx("issuer", `Warrant contract deployed: ${deployed.contractId}`, deployed.tx.hash);
const grant = await grantManager(issuer, registry.contractId, deployed.contractId);
run.tx("issuer", "the Warrant contract is a manager of the registry", grant.hash);
const file: InstanceFile = {
  network: "testnet",
  networkPassphrase: TESTNET.passphrase,
  contract: deployed.contractId,
  note: "Instance of npm run request-run (testnet): one request by account and period, in two warrants. Test guardians, not real ones.",
  deployedLedger: deployed.tx.ledger,
  deployTx: deployed.tx.hash,
  grantTx: grant.hash,
  wasmSha256: wasmBytes("warrant").sha256,
  registry: registry.contractId,
  auditorId: 0,
  token: token.contractId,
  guardians: cards.map((c, i) => ({ index: i + 1, address: c.address, x25519: `x25519:${toHex(c.x25519)}`, label: c.label ?? `guardian ${i + 1}` })),
};
saveInstance(run.instance, file);
await Promise.all([1, 2, 3].map((i) => guardian(i, ["next", "--wait", "15m"])));
const chain = new WarrantClient(deployed.contractId, deployed.tx.ledger);
const gk = (await chain.groupKey())!;
if (!gk.inRegistry) run.tx("issuer", "finalize_key", (await chain.finalizeKey(issuer, gk.epoch)).hash);
assert.equal(toHex((await registryKey(registry.contractId, 0))!), toHex(gk.key), "the registry's key is the guardians'");
await authority(["register", "--record"]);

// 2. Wallets and transfers.
const client = sdkClient({ token: token.contractId, verifier, registry: registry.contractId });
const w = { alice: wallet("alice", alice, token.contractId), bob: wallet("bob", bob, token.contractId), carol: wallet("carol", carol, token.contractId) };
const engines = new Map(Object.values(w).map((x) => [x.name, engine(client, x, token.ledger, run.dir)] as const));
await Promise.all(
  Object.values(w).map(async (x) => {
    run.tx(x.name, "registered under auditor id 0", (await register(client, x, 0)).hash);
    run.tx(x.name, "deposit", await deposit(client, x, 100n * XLM));
    run.tx(x.name, "merge", await merge(client, x));
  }),
);
interface Sent {
  tx: string;
  from: string;
  to: string;
  ledger: number;
  where: "before" | "inside" | "after";
  proofMs: number;
}
const sent: Sent[] = [];
const send = async (from: Wallet, to: Wallet, amount: bigint, where: Sent["where"]) => {
  const r = await transfer(client, from, engines.get(from.name)!, to, amount);
  const { ledger } = await waitForTx(r.hash);
  sent.push({ tx: r.hash, from: from.name, to: to.name, ledger, where, proofMs: r.proofMs });
  run.tx(from.name, `confidential transfer to ${to.name}, ${where} the period, ledger ${ledger} (proof ${(r.proofMs / 1000).toFixed(1)} s)`, r.hash);
};
const transfersFrom = Date.now();
await send(w.alice, w.bob, 5n * XLM, "before");
const from = (await ledgerTime()) + 1;
await until(from, "the period to start");
await Promise.all([
  (async () => {
    for (let i = 1; i <= 7; i += 1) await send(w.alice, w.bob, BigInt(i) * XLM, "inside");
  })(),
  (async () => {
    for (let i = 1; i <= 2; i += 1) await send(w.bob, w.alice, BigInt(10 + i) * XLM, "inside");
  })(),
  (async () => {
    for (let i = 1; i <= 2; i += 1) await send(w.carol, w.bob, BigInt(20 + i) * XLM, "inside");
  })(),
]);
const to = (await ledgerTime()) + 1;
await until(to, "the period to end");
await send(w.alice, w.bob, 9n * XLM, "after");
await closeProvers();
const transferSeconds = Math.round((Date.now() - transfersFrom) / 1000);
run.log(`${sent.length} transfers in ${transferSeconds} s; the period is ${utcText(from)} until ${utcText(to)}`);

// 3. The request: account and period, and nothing else named by hand.
const legal = join(run.dir, "order.txt");
writeFileSync(legal, LEGAL);
const period = ["--account", w.alice.address, "--from", utcText(from), "--until", utcText(to)];
const asked = await authority(["request", ...period, "--ordinary", "--legal-file", legal, "--notice", `${NOTICE}s`, "--expires", `${NOTICE - 60}s`, "--record"]);
assert.match(asked, /request: 9 transfer\(s\) in 2 warrant\(s\): 1, 2/);

// 4. An authority that leaves one transfer out of its statement: the guardian's review names it, and approve refuses.
const auth = loadAuthority(run.home("authority"))!;
const inst = () => loadInstance(run.instance) as DeployedInstance;
const query = { contract: deployed.contractId, token: token.contractId, account: w.alice.address, from, to };
const shown = await readAccountTransfers(query);
const left = shown.transfers[4]!;
const short = prepareRequest(query, { ...shown, transfers: shown.transfers.filter((t) => t !== left) });
await openRequest(chain, auth, short, { legalText: LEGAL, noticeIn: NOTICE, expiresIn: NOTICE - 60, checked: false }, (x) => {
  run.tx("authority", `warrant ${x.id} opened: a request that leaves out transfer ${left.txHash}`, x.tx.hash);
  saveInstance(run.instance, recordOpened(inst().file, auth, x));
});
const bad = await refused("guardian", "g1", ["review", "3"]);
assert.match(bad, new RegExp(`leaves out 1 transfer.*${left.txHash}`));
assert.match(bad, /NOT COMPLETE/);
const no = await refused("guardian", "g1", ["approve", "3", "--confirm", "00000000"]);
await Promise.all([1, 2].map((i) => guardian(i, ["reject", "3"])));
assert.equal((await chain.status(3)).state, "Rejected");

// 5. Guardians 1 and 2 review both parts, see the request complete, approve and deliver.
const reviews: Record<string, string> = {};
for (const id of [1, 2]) {
  const codes: string[] = [];
  for (const i of [1, 2]) {
    const text = await guardian(i, ["review", String(id)]);
    assert.match(text, /COMPLETE: its 2 part\(s\) name exactly the 9 transfers/);
    assert.doesNotMatch(text, /FAIL/);
    reviews[String(id)] ??= text;
    codes.push(/approve \d+ --confirm ([0-9a-f]{8})/.exec(text)![1]!);
  }
  const done = await Promise.all([1, 2].map((i) => guardian(i, ["approve", String(id), "--wait", "5m", "--confirm", codes[i - 1]!])));
  for (const text of done) assert.match(text, /delivery recorded: warrant/);
}

// 6. The authority opens the nine amounts.
let opened = 0;
for (const id of [1, 2]) opened += ((await authority(["result", String(id)])).match(/^OPENED transfer/gm) ?? []).length;
assert.equal(opened, 9);

// 7. The notice date: scopes, deliveries and order texts in public.
for (const id of [1, 2]) {
  await until((await chain.warrant(id))!.noticeAt + 1, `the notice date of warrant ${id}`);
  await authority(["publish", String(id), "--record"]);
}

// 8. The public check: live, with the statement in hand, and from the snapshot.
const pub = inst();
const statement = statementIn(Object.values(pub.publishedDocuments)[0]!.text)!.statement;
const statementFile = join(run.dir, "statement.txt");
writeFileSync(statementFile, `${renderStatement(statement)}\n`);
await sleep(10_000);
const live = await run.run("verify", "anyone", ["--instance", run.instance, "--statement", statementFile], env);
assert.match(live, /COMPLETE: warrants 1, 2 together name exactly the 9 transfers/);
const info = infoOf(parseInstance(JSON.parse(readFileSync(run.instance, "utf8")), run.instance) as DeployedInstance);
const snapshot = join(run.dir, "request-snapshot.json");
writeFileSync(snapshot, toJsonText(await collect(new LiveReader(info), info)));
const offline = await run.run("verify", "anyone", ["--snapshot", snapshot], env);
assert.match(offline, /COMPLETE: warrants 1, 2 together/);

// 9. The record.
const pick = (text: string, re: RegExp) => text.split("\n").filter((l) => re.test(l)).map((l) => l.trim().split(run.dir).join("<run>"));
const date = new Date(started).toISOString().slice(0, 10);
const name = `testnet-request-${["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"][new Date(started).getUTCMonth()]}${date.slice(8)}`;
const summary = {
  run: "npm run request-run",
  date,
  seconds: Math.round((Date.now() - started) / 1000),
  contract: deployed.contractId,
  deployTx: deployed.tx.hash,
  wasmSha256: file.wasmSha256,
  registry: registry.contractId,
  token: token.contractId,
  verifier,
  accounts: { alice: w.alice.address, bob: w.bob.address, carol: w.carol.address, authority: auth.address, guardians: cards.map((c) => c.address) },
  request: { account: w.alice.address, from: utcText(from), until: utcText(to), statement: renderStatement(statement).split("\n") },
  transfers: { count: sent.length, seconds: transferSeconds, list: sent.sort((a, b) => a.ledger - b.ledger).map((t) => ({ ...t, named: t.where === "inside" && (t.from === "alice" || t.to === "alice") })) },
  warrants: { "1": "part 1: 8 transfers, approved by guardians 1 and 2, published", "2": "part 2: 1 transfer, approved by guardians 1 and 2, published", "3": `a request that leaves out transfer ${left.txHash}: review FAIL, rejected by guardians 1 and 2` },
  guardianReview: Object.fromEntries(Object.entries(reviews).map(([id, t]) => [id, pick(t, /request/i)])),
  refusedReview: pick(bad, /request/i),
  refusedApprove: pick(no, /refus/i),
  verify: pick(live, /statement in|part \d+ of|COMPLETE|facts checked/),
  verifyOffline: pick(offline, /COMPLETE|facts checked/),
  opened,
  transactions: await run.facts(),
  processes: run.procs,
};
const record = process.env.WARRANT_WRITE_EVIDENCE === "1";
run.writeEvidence(name, summary, record);
if (record) {
  mkdirSync(join(ROOT, "reference"), { recursive: true });
  copyFileSync(run.instance, join(ROOT, "reference", "request.json"));
  copyFileSync(snapshot, join(ROOT, "reference", "request-snapshot.json"));
}
run.log(`done in ${summary.seconds} s; instance ${deployed.contractId}, token ${token.contractId}`);

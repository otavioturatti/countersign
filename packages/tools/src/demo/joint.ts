/**
 * npm run demo:joint (testnet only, 6 to 10 minutes): one warrant where the
 * authority is a joint account of a requester and a court, and guardian 3's
 * seat is the account of an organisation with three officers, two of whom
 * must sign. The Warrant contract is the pinned build, unchanged: the network
 * enforces both rules through the accounts' signers (packages/chain/src/joint.ts).
 *
 *  1. Accounts: the authority's own key (the requester) and the court's weigh
 *     1 each, threshold 2; the organisation's own key weighs 0 and each
 *     officer 1, threshold 2.
 *  2. A fresh OpenZeppelin stack and Warrant instance; the key ceremony, where
 *     two officers sign everything guardian 3 sends.
 *  3. A confidential transfer from Alice to Bob.
 *  4. The requester sends open_warrant alone: refused by the network. Then it
 *     hands the once-signed transaction to the court in a file, and the court
 *     completes it with the code of npm run cosign.
 *  5. Guardian 1 approves. One officer sends the organisation's approve alone:
 *     refused. Two officers approve and deliver, guardian 1 delivers.
 *  6. The authority opens the transfer, and the amount is compared with what
 *     Alice's own wallet knows. At the notice date the trail is published.
 *
 * This warrant is an ordinary one (two sealed deliveries, published at the
 * notice date). With --separate --record it runs something else and adds it to
 * that record: the authority's own commands in two processes, on a checked
 * warrant (joint-separate.ts).
 *
 * One computer plays every part here, each with its own key and folder. The
 * officers authorize what the seat sends; the seat's key share is one file in
 * one folder, not split among them.
 *
 * A refused transaction never enters a ledger, so there is none to link: the
 * record keeps its envelope and the network's answer. Writes the record to
 * .warrant-demo/joint (not versioned), or with --record to
 * reference/joint-testnet.json. Every key is new, lives in a temporary folder
 * deleted at the end, and is neither printed nor recorded.
 */

import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";

import { Asset, Keypair, Operation, nativeToScVal, xdr, type Transaction } from "@stellar/stellar-sdk";
import {
  HandoffSigner,
  JointSigner,
  RefusedError,
  RpcTransferLookup,
  TESTNET,
  WarrantClient,
  addrVal,
  bytesVal,
  deployWarrant,
  errorMessage,
  explorerTx,
  fundWithFriendbot,
  grantManager,
  invokeContract,
  makeJoint,
  parseCard,
  parseInstance,
  popBindings,
  readAccountSigners,
  registryKey,
  rpcServer,
  sendOnce,
  submitClassic,
  u32Val,
  waitForTx,
  warrantPins,
  type DeployedInstance,
  type InstanceFile,
} from "@warrant/chain";
import { H, fromHex, mul, pointToBytes, secureScalar, toHex } from "@warrant/core";

import { createAuthority, openResult, openWarrant, publishTrail, registerAuthority, scopeFromTransfers, type AuthorityIdentity } from "../../../cli/src/authority-core.js";
import { createCosigner, fileHandOff, runCosign } from "../../../cli/src/cosign.js";
import { approveAndDeliver, dkgStep, guardianContext, runNext, type GuardianContext } from "../../../guardian/src/guardian.js";
import { initIdentity, type Identity } from "../../../guardian/src/identity.js";
import { REPO_ROOT, currentVerifier, demoDir, deployContract, deployVerifier, ensureWasm, verifierHealthy, wasmBytes } from "../infra.js";
import { keepSeparate, readJointRecord, jointLiveChecks, jointRecordChecks, jointRecordPath, liveJointReader, type JointAccount, type JointRecord, type JointTx, type RefusedAttempt } from "../joint-record.js";
import { bold, checkLine, dim, xlm } from "../ui.js";
import { runSeparate } from "./joint-separate.js";
import { DEMO_PROFILE } from "./profile.js";
import { closeProvers, deposit, engine, merge, register, sdkClient, spendable, transfer, wallet } from "./wallets.js";
import { usage } from "../usage.js";

const AMOUNT = 250_000_000n;
const DEPOSIT = 500_000_000n;
const NOTICE_IN = 240;
const SEAT = 3;

const say = (s = "") => process.stdout.write(`${s}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const transactions: JointTx[] = [];

/** Files a transaction; with its envelope when it is one of a joint account. */
async function record(what: string, hash: string, joint = false): Promise<void> {
  const t = await waitForTx(hash);
  transactions.push({ what, hash, ledger: t.ledger, ...(joint ? { envelope: t.envelope.toXDR("base64") } : {}) });
  say(`  ${what}`);
  say(`    ${dim(explorerTx(hash))}`);
}

/** Friendbot limits how often it is asked: wait and ask again, longer each time. */
async function fund(address: string): Promise<"funded" | "existed"> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fundWithFriendbot(address);
    } catch (err) {
      if (attempt >= 6) throw err;
      say(dim(`  ${errorMessage(err)}; asking again in ${attempt * 10} s`));
      await sleep(attempt * 10_000);
    }
  }
}

const sequence = async (account: string) => (await rpcServer().getAccount(account)).sequenceNumber();

/** Runs `write` with one key of a joint account, sends what it signs, and returns the network's refusal. Anything but a refusal ends the demo. */
async function refusedAlone(what: string, account: RefusedAttempt["account"], address: string, key: Keypair, write: (signer: Keypair) => Promise<unknown>): Promise<RefusedAttempt> {
  const sequenceBefore = await sequence(address);
  let sent: { tx: Transaction; method: string } | undefined;
  const alone = new HandoffSigner(address, [key], 120, async (tx, method) => {
    sent = { tx, method };
    const answer = await sendOnce(tx);
    if (answer.accepted) throw new Error(`${what}: the network accepted it, with one signature`);
    throw new RefusedError(answer, method);
  });
  try {
    await write(alone);
  } catch (err) {
    if (!(err instanceof RefusedError) || !sent) throw err;
    const { hash, status, code, errorResultXdr } = err.answer;
    say(`  ${what}: ${status}, ${code}; no transaction on chain`);
    return { what, account, method: sent.method, signedBy: key.publicKey(), hash, envelope: sent.tx.toXDR(), status, code: code!, errorResultXdr: errorResultXdr ?? "", sequenceBefore, sequenceAfter: await sequence(address) };
  }
  throw new Error(`${what}: nothing refused it`);
}

async function jointAccount(address: string, names: Record<string, string>, setupTx: string): Promise<JointAccount> {
  return { ...(await readAccountSigners(address)), names, setupTx };
}

async function deployStack(issuer: Keypair): Promise<{ verifier: string; registry: string; token: string; tokenLedger: number }> {
  const me = issuer.publicKey();
  let verifier = currentVerifier();
  const health = await verifierHealthy(verifier);
  if (!health.ok) {
    say(`  the shared verifier is not usable (${health.why}): deploying one`);
    verifier = await deployVerifier(issuer, (l) => say(`  ${l}`));
  }
  for (const role of ["registry", "token", "warrant"] as const) await ensureWasm(issuer, role);
  const registry = await deployContract(issuer, wasmBytes("registry").sha256, [addrVal(me), addrVal(me)], "deploy auditor registry");
  await record(`auditor registry deployed: ${registry.contractId}`, registry.tx);
  const compliance = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("policy"), val: xdr.ScVal.scvVoid() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("sac_passthrough"), val: nativeToScVal(false) }),
  ]);
  const token = await deployContract(issuer, wasmBytes("token").sha256, [addrVal(me), addrVal(Asset.native().contractId(TESTNET.passphrase)), addrVal(verifier), addrVal(registry.contractId), compliance], "deploy confidential token");
  await record(`confidential token deployed: ${token.contractId}`, token.tx);
  // The single key an issuer has before adopting Warrant; its secret half is dropped here.
  await invokeContract(issuer, registry.contractId, "register_key", [u32Val(0), bytesVal(pointToBytes(mul(secureScalar(), H))), addrVal(me)]);
  return { verifier, registry: registry.contractId, token: token.contractId, tokenLedger: token.ledger };
}

async function run(tmp: string, toReference: boolean): Promise<void> {
  say(bold("npm run demo:joint: a joint authority and an organisation's guardian seat (testnet)"));

  // ------------------------------------------------------------ 1. accounts
  say(bold("\n1. Accounts"));
  const [issuer, aliceKey, bobKey] = [Keypair.random(), Keypair.random(), Keypair.random()];
  await fund(issuer.publicKey());
  const homes = [1, 2, 3].map((i) => join(tmp, `guardian-${i}`));
  const ids: Identity[] = [];
  for (const [i, h] of homes.entries()) {
    const r = await initIdentity(h, { label: i + 1 === SEAT ? "Example Organisation, testnet fiction" : `joint demo guardian ${i + 1}`, fund });
    if (r.funding instanceof Error) throw r.funding;
    ids.push(r.identity);
  }
  const requester = createAuthority(join(tmp, "requester"), "Example requester and court, testnet fiction");
  const courtHome = join(tmp, "court");
  const court = createCosigner(courtHome);
  const officers = [Keypair.random(), Keypair.random(), Keypair.random()] as [Keypair, Keypair, Keypair];
  await submitClassic(issuer, [aliceKey.publicKey(), bobKey.publicKey(), requester.address].map((destination) => Operation.createAccount({ destination, startingBalance: "100" })), "create accounts");

  const authoritySetup = await makeJoint(requester.keypair, { cosigners: [{ key: court.publicKey(), weight: 1 }], masterWeight: 1, threshold: 2 });
  await record("authority account: requester 1, court 1, threshold 2", authoritySetup.hash);
  const seat = ids[SEAT - 1]!;
  const seatSetup = await makeJoint(seat.keypair, { cosigners: officers.map((o) => ({ key: o.publicKey(), weight: 1 })), masterWeight: 0, threshold: 2 });
  await record("organisation account: officers 1, 1 and 1, its own key 0, threshold 2", seatSetup.hash);
  const authority = await jointAccount(requester.address, { [requester.address]: "requester (the account's own key)", [court.publicKey()]: "court" }, authoritySetup.hash);
  const organisation = await jointAccount(seat.address, { [seat.address]: "the account's own key", ...Object.fromEntries(officers.map((o, i) => [o.publicKey(), `officer ${i + 1}`])) }, seatSetup.hash);
  const twoOfficers = new JointSigner(seat.address, [officers[0], officers[1]]);
  const bothParties: AuthorityIdentity = { ...requester, keypair: new JointSigner(requester.address, [requester.keypair, court]) };

  // ------------------------------------------------------------ 2. stack, instance, key ceremony
  say(bold("\n2. A fresh token and Countersign instance, and the key ceremony"));
  const stack = await deployStack(issuer);
  const cards = homes.map((h) => parseCard(readFileSync(join(h, "card.txt"), "utf8")));
  const wasmSha256 = wasmBytes("warrant").sha256;
  // --record rewrites the committed record, and this run does not play its separate part.
  const complete = toReference ? keepSeparate(existsSync(jointRecordPath()) ? readJointRecord(jointRecordPath()) : null) : (r: JointRecord) => r;
  const d = await deployWarrant(issuer, { wasmHash: wasmSha256, registry: stack.registry, auditorId: 0, cards, profile: DEMO_PROFILE, salt: randomBytes(32) });
  await record(`Countersign deployed: ${d.contractId} (the pinned build ${wasmSha256.slice(0, 8)})`, d.tx.hash);
  await grantManager(issuer, stack.registry, d.contractId);
  const file: InstanceFile = {
    network: "testnet",
    networkPassphrase: TESTNET.passphrase,
    contract: d.contractId,
    note: "npm run demo:joint instance (testnet).",
    deployedLedger: d.tx.ledger,
    deployTx: d.tx.hash,
    wasmSha256,
    registry: stack.registry,
    auditorId: 0,
    token: stack.token,
    guardians: cards.map((c, i) => ({ index: i + 1, address: c.address, x25519: `x25519:${toHex(c.x25519)}`, label: ids[i]!.label })),
    labels: { [requester.address]: requester.label },
    documents: {},
  };
  const instance = parseInstance(file, "demo:joint") as DeployedInstance;
  const chain = new WarrantClient(d.contractId, d.tx.ledger);
  const transfers = new RpcTransferLookup(stack.token);
  const pins = warrantPins(REPO_ROOT);
  const ctxs: GuardianContext[] = [];
  for (const [i, id] of ids.entries()) {
    const identity = i + 1 === SEAT ? { ...id, keypair: twoOfficers } : id;
    ctxs.push(await guardianContext({ home: homes[i]!, identity, instance, chain, transfers, pinnedWasm: pins.map((p) => p.sha256), popBindings: popBindings(pins) }));
  }
  const ceremony = async () => {
    for (let round = 0; round < 20; round += 1) {
      const outs = [];
      for (const c of ctxs) {
        const o = await dkgStep(c);
        if (o.kind === "acted") await record(`guardian ${c.index}: key ceremony, ${o.step}${c.index === SEAT ? " (signed by officers 1 and 2)" : ""}`, o.tx.hash, c.index === SEAT);
        outs.push(o);
      }
      if (outs.every((o) => o.kind === "done")) return;
      await sleep(1000);
    }
    throw new Error("the key ceremony did not finish");
  };
  const sdk = sdkClient(stack);
  const [alice, bob] = [wallet("alice", aliceKey, stack.token), wallet("bob", bobKey, stack.token)];
  const aliceEngine = engine(sdk, alice, stack.tokenLedger, tmp);
  const wallets = async () => {
    await Promise.all([register(sdk, alice, 0), register(sdk, bob, 0)]);
    await deposit(sdk, alice, DEPOSIT);
    await merge(sdk, alice);
  };
  await Promise.all([ceremony(), wallets()]);
  let gk = await chain.groupKey();
  if (gk && !gk.inRegistry) {
    await chain.finalizeKey(issuer, gk.epoch);
    gk = await chain.groupKey();
  }
  const inRegistry = await registryKey(stack.registry, 0);
  if (!gk || inRegistry === null || toHex(inRegistry) !== toHex(gk.key)) throw new Error("the group key is not in the registry");
  say(`  group key ${toHex(gk.key).slice(0, 16)}... is the registry's key for auditor id 0`);

  // ------------------------------------------------------------ 3. a transfer
  say(bold("\n3. Alice sends Bob a confidential transfer"));
  const sent = await transfer(sdk, alice, aliceEngine, bob, AMOUNT);
  await record(`transfer of ${xlm(AMOUNT)} XLM (the amount is encrypted on chain)`, sent.hash);
  const walletBalance = (await spendable(aliceEngine)).v;

  // ------------------------------------------------------------ 4. the joint authority
  say(bold("\n4. The authority: requester and court"));
  const reg = await registerAuthority(chain, bothParties);
  if (reg) await record("propose_authority, signed by the requester and the court", reg.hash, true);
  const items = await scopeFromTransfers(transfers, [{ txHash: fromHex(sent.hash) }]);
  const order = { items, checked: false, legalText: "Example Court, testnet fiction: order demo-joint/1", noticeIn: NOTICE_IN, expiresIn: NOTICE_IN - 10 };
  const refused: RefusedAttempt[] = [];
  refused.push(await refusedAlone("open_warrant by the requester alone", "authority", requester.address, requester.keypair, (signer) => openWarrant(chain, { ...requester, keypair: signer }, order)));

  const handoff = join(tmp, "open-warrant.json");
  const courtLines: string[] = [];
  let courtSigned: Promise<number> | undefined;
  const toFile = fileHandOff(handoff, () => {}, rpcServer(), 2000);
  const signer = new HandoffSigner(requester.address, [requester.keypair], 1800, (tx, method, sealed) => {
    const done = toFile(tx, method, sealed); // writes the file before it waits
    say("  the requester signs and writes the transaction to a file; the court reads it, signs and sends:");
    courtSigned = runCosign([handoff, "--identity", courtHome, "--yes"], { say: (l) => courtLines.push(l), home: courtHome, instanceContract: d.contractId, readSigners: (a) => readAccountSigners(a), port: rpcServer(), confirm: null });
    return Promise.all([done, courtSigned]).then(([t]) => t);
  });
  const w = await openWarrant(chain, { ...requester, keypair: signer }, order);
  for (const l of courtLines) say(`    ${dim(`court | ${l}`)}`);
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  await record(`open_warrant ${w.id}, signed by the requester and then by the court`, w.tx.hash, true);

  // ------------------------------------------------------------ 5. the guardians
  say(bold("\n5. Guardian 1 and the organisation's seat"));
  const acted: { guardian: number; kind: string; hash: string }[] = [];
  const emit = (guardian: number) => (e: { kind: string; link?: string }) => {
    const hash = /tx\/([0-9a-f]{64})/.exec(e.link ?? "")?.[1];
    if (hash && ["authority-endorsed", "voted", "delivered"].includes(e.kind)) acted.push({ guardian, kind: e.kind, hash });
  };
  const flush = async () => {
    const label: Record<string, string> = { "authority-endorsed": "approve_authority", voted: "approve", delivered: "deliver" };
    for (const a of acted.splice(0)) await record(`guardian ${a.guardian}: ${label[a.kind]}${a.guardian === SEAT ? " (signed by officers 1 and 2)" : ""}`, a.hash, a.guardian === SEAT);
  };
  await approveAndDeliver(ctxs[0]!, w.id, { waitSeconds: 0, emit: emit(1), recordFromReading: true });
  await flush();
  // The seat's endorsement goes ahead of its vote, so that the officer's lone approve is stopped by its signatures and by nothing else.
  await record("guardian 3: approve_authority (signed by officers 1 and 2)", (await chain.approveAuthority(twoOfficers, requester.address)).hash, true);
  refused.push(await refusedAlone("approve by one officer alone", "organisation", seat.address, officers[0], (s) => chain.approve(s, w.id)));
  await approveAndDeliver(ctxs[SEAT - 1]!, w.id, { waitSeconds: 0, emit: emit(SEAT), recordFromReading: true });
  const approveTx = acted.find((a) => a.kind === "voted")?.hash;
  await flush();
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: emit(1) });
  await flush();
  const after = (await chain.warrant(w.id))!;
  if (!approveTx || after.delivered.length !== 2) throw new Error(`warrant ${w.id}: delivered by [${after.delivered.join(", ")}], expected guardians 1 and ${SEAT}`);

  // ------------------------------------------------------------ 6. opening
  say(bold("\n6. The opening"));
  const opened = (await openResult(chain, requester, transfers, w.id)).events[0];
  if (!opened?.cTransferOk || opened.amount !== AMOUNT || opened.senderBalance !== walletBalance) throw new Error("the opening does not match what Alice's wallet knows");
  say(`  opened with guardians ${opened.used.join(" and ")}: ${xlm(opened.amount)} XLM, Alice's balance after ${xlm(opened.senderBalance)} XLM; her own wallet says the same`);
  say(dim("  waiting for the notice date, to publish the trail"));
  while ((await chain.now()) <= w.noticeAt) await sleep(5000);
  for (const [i, t] of (await publishTrail(chain, bothParties, w.id)).entries()) await record(i === 0 ? "reveal_scope, sent by the joint authority" : `publish_delivery ${i}, sent by the joint authority`, t.hash, true);

  for (const x of refused) if ((await rpcServer().getTransaction(x.hash)).status !== "NOT_FOUND") throw new Error(`${x.what}: the RPC knows transaction ${x.hash}`);

  // ------------------------------------------------------------ the record
  const rec: JointRecord = complete({
    kind: "warrant-joint-run",
    version: 1,
    network: "testnet",
    recordedAt: new Date().toISOString(),
    note: "npm run demo:joint. One computer played every part, each with its own key and folder. The refused attempts never entered a ledger: their envelopes and the network's answers are recorded here, and the chain shows only the accounts' signers. The organisation's key share is one file on one computer, not split among its officers. No secret is recorded.",
    contract: d.contractId,
    deployedLedger: d.tx.ledger,
    wasmSha256,
    registry: stack.registry,
    token: stack.token,
    groupKey: toHex(gk.key),
    authority,
    organisation: { ...organisation, seat: SEAT },
    refused,
    warrant: {
      id: w.id,
      transferTx: sent.hash,
      openTx: w.tx.hash,
      organisationApproveTx: approveTx,
      approvals: after.approvals,
      delivered: after.delivered,
      openedBy: opened.used,
      openedAmount: opened.amount.toString(),
      sentAmount: AMOUNT.toString(),
      openedSenderBalance: opened.senderBalance.toString(),
      walletBalance: walletBalance.toString(),
    },
    transactions,
  });
  const out = toReference ? jointRecordPath() : join(demoDir(), "joint", "joint-testnet.json");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(rec, null, 2)}\n`);
  say(bold("\nChecks of this run"));
  const lines = [...jointRecordChecks(rec), ...(await jointLiveChecks(rec, liveJointReader)).lines];
  for (const l of lines) say(checkLine(l));
  say(`\nwrote ${relative(REPO_ROOT, out)}${toReference ? "; npm run verify -- --joint checks it again" : " (not versioned; --record writes reference/joint-testnet.json)"}`);
  if (lines.some((l) => l.verdict === "fail")) throw new Error("a check of this run failed");
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(usage(import.meta.url, { flags: ["--record", "--separate"] }));
    return;
  }
  const unknown = argv.find((a) => a !== "--record" && a !== "--separate");
  if (unknown) throw new Error(`unknown option ${unknown} (npm run demo:joint -- --help)`);
  const separate = argv.includes("--separate");
  if (separate && !argv.includes("--record")) throw new Error("--separate adds to the committed record: give --record too");
  const tmp = mkdtempSync(join(tmpdir(), "warrant-joint-"));
  // Throwaway keys in tmp, deleted at the end: nothing goes into this computer's keystore.
  process.env.WARRANT_KEYSTORE = "off";
  try {
    if (separate) await runSeparate(tmp, { fund, deployStack });
    else await run(tmp, argv.includes("--record"));
  } finally {
    await closeProvers();
    rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`error: ${errorMessage(err)}\n`);
  process.exitCode = 1;
});

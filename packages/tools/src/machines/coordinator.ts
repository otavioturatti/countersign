/**
 * The coordinator of the three-machines run, which is also the issuer, the
 * sender's wallet and the authority. It deploys a fresh instance once the
 * three guardian machines are ready, makes a confidential transfer, asks for
 * it with a warrant, opens the amount and compares it with what the sender's
 * wallet says. It never holds a share of the key.
 */

import { randomBytes } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Asset, Keypair, Operation, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  RpcTransferLookup,
  TESTNET,
  WarrantClient,
  addrVal,
  bindAuditor,
  deployWarrant,
  errorMessage,
  explorerAccount,
  explorerContract,
  explorerTx,
  parseInstance,
  registryKey,
  rpcServer,
  submitClassic,
  submitOp,
  waitForTx,
  wasmInstalled,
  withPublishedDocuments,
  type DeployedInstance,
  type InstanceFile,
} from "@warrant/chain";
import { fetchEvents } from "@warrant/confidential-token-sdk";
import { fromHex, toHex } from "@warrant/core";

import { createAuthority, openResult, openWarrant, publishTrail, publishableOrders, recordOpened, registerAuthority, scopeFromTransfers } from "../../../cli/src/authority-core.js";
import { deployProfile } from "../../../cli/src/profile.js";
import { deposit, engine, merge, register, registeredUnder, sdkClient, spendable, transfer, wallet, closeProvers } from "../demo/wallets.js";
import { DEFAULT_VERIFIER, REPO_ROOT, codeKey, deployContract, ensureWasm, restoreEntries, sha256hex, verifierHealthy, wasmBytes } from "../infra.js";
import { LiveReader, describeEnvelope, infoOf } from "../live.js";
import { xlm } from "../ui.js";
import { allArrived, arrivalMs } from "./arrivals.js";
import { COORDINATOR_SLOT, DONE, GUARDIANS, READY, announce, announceBlob, failedStatus, guardianSlot, readData, readSlot, readStatus, statusEntry } from "./board.js";
import { APPROVERS, type WarrantNote } from "./guardian-machine.js";
import { fund, header, type Machine } from "./machine.js";
import { parseRecord, summaryMarkdown, wholeRun, type MachineTx, type MachinesRecord } from "./record.js";
import { Stop, again, until } from "./wait.js";

const MIN = 60_000;
const AUDITOR_ID = 0;
const DEPOSIT = 500_000_000n;
const AMOUNT = 175_000_000n;
/** Seconds the two guardians have to approve and deliver; the notice date comes right after. */
const EXPIRES_IN = 480;
const NOTICE_IN = 485;
/** The auditor registry with the fix for OpenZeppelin issue #983 (wasm/oz-983): it takes the key only with the quorum's proof of possession. */
const REGISTRY = { path: "wasm/oz-983/auditor-registry-26551acc.wasm", sha256: "26551acce3d4dfcbe8273dcb8a00867d141e954ba14e21d461d64d6430af5185" };
const AUTHORITY_LABEL = "Example Court (testnet fiction)";
const LEGAL_TEXT = "Example Court (testnet fiction): disclose the amount of one transfer between two test accounts. A demonstration, not a real order.";

export async function coordinatorRole(m: Machine, o: { out: string; url: string | null; commit: string }): Promise<void> {
  try {
    await coordinate(m, o);
  } finally {
    await closeProvers();
  }
}

async function coordinate(m: Machine, o: { out: string; url: string | null; commit: string }): Promise<void> {
  const { say } = m;
  const startedAt = new Date().toISOString();
  const link = (what: string, hash: string) => say(`${what}\n  ${explorerTx(hash)}`);
  header(m, "coordinator and authority");
  const me = Keypair.random();
  await fund(m, me.publicKey());
  say(`ADDRESS coordinator (${m.os}): ${me.publicKey()}\n  ${explorerAccount(me.publicKey())}`);
  m.onFailure = async (why) => void (await announce(me, [failedStatus(why)]));

  say("1. the board");
  await fund(m, m.board.publicKey());
  const own = [
    { name: "run", value: m.board.rawPublicKey() },
    { name: "role", value: Buffer.from(COORDINATOR_SLOT) },
    { name: "os", value: Buffer.from(m.os) },
    statusEntry(READY),
  ];
  link("this machine wrote its address into the coordinator slot of the board", (await announce(me, own, { keypair: m.board, slot: COORDINATOR_SLOT })).hash);

  say("2. a confidential token of its own, while the guardians' machines install");
  const healthy = await again("reading the verifier", () => verifierHealthy(DEFAULT_VERIFIER), say);
  if (!healthy.ok) throw new Stop(`the pinned verifier ${DEFAULT_VERIFIER} is not usable: ${healthy.why} (npm run doctor says how to renew it)`);
  await registryWasm(me);
  for (const role of ["token", "warrant"] as const) {
    const w = await again(`${role} wasm`, () => ensureWasm(me, role), say, 3);
    if (w.tx) link(`${role} wasm ${w.action}`, w.tx);
  }
  const self = addrVal(me.publicKey());
  const registry = await deployContract(me, REGISTRY.sha256, [self, self], "deploy the registry");
  link(`auditor registry ${registry.contractId}, the build with the fix for OpenZeppelin issue #983`, registry.tx);
  const compliance = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("policy"), val: xdr.ScVal.scvVoid() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("sac_passthrough"), val: nativeToScVal(false) }),
  ]);
  const token = await deployContract(me, wasmBytes("token").sha256, [self, addrVal(Asset.native().contractId(TESTNET.passphrase)), addrVal(DEFAULT_VERIFIER), addrVal(registry.contractId), compliance], "deploy the token");
  link(`confidential token ${token.contractId}, OpenZeppelin v0.8.0 over testnet XLM`, token.tx);

  say("3. the three guardian machines");
  const found = new Map<number, { address: string; x25519: Uint8Array; os: string }>();
  const board = m.board.publicKey();
  const failed = async (): Promise<void> => {
    for (const [i, g] of found) {
      const s = await readStatus(readData, g.address);
      if (s?.startsWith("failed")) throw new Stop(`guardian ${i} (${g.os}) stopped (${s})`);
    }
  };
  let complained = "";
  await allArrived(GUARDIANS.map((i) => `guardian ${i}`), async (role) => {
    const i = Number(role.slice(-1));
    const s = await readSlot(readData, board, guardianSlot(i));
    if (s.kind === "invalid" && s.why !== complained) say(`ignored: ${(complained = s.why)}`);
    if (s.kind !== "ok" || !s.x25519) return null;
    if ([...found.values()].some((g) => g.address === s.address)) throw new Stop(`slot ${guardianSlot(i)} names an address that already stands for another guardian`);
    found.set(i, { address: s.address, x25519: s.x25519, os: s.os });
    say(`guardian ${i} is ready: ${s.address} (${s.os})`);
    return s.address;
  }, { timeoutMs: arrivalMs(), startedAt: m.startedAt, check: failed, say });
  await failed();
  const cards = GUARDIANS.map((i) => found.get(i)!);

  say("4. the contract, with those three guardians: the ceremony starts now");
  const wasmHash = wasmBytes("warrant").sha256;
  const d = await deployWarrant(me, { wasmHash, registry: registry.contractId, auditorId: AUDITOR_ID, cards, profile: deployProfile({ minNotice: "60", grace: "300" }), mode: "Bound", salt: randomBytes(32) });
  say(`CONTRACT ${d.contractId}\n  ${explorerContract(d.contractId)}`);
  link("deployed", d.tx.hash);
  const bind = await bindAuditor(me, registry.contractId, AUDITOR_ID, d.contractId);
  link("the registry binds its auditor id 0 to the contract", bind.hash);
  let file: InstanceFile & { contract: string } = {
    network: "testnet",
    networkPassphrase: TESTNET.passphrase,
    contract: d.contractId,
    note: "A run of npm run machines: three guardians on three machines, set up through the testnet alone.",
    deployedLedger: d.tx.ledger,
    deployTx: d.tx.hash,
    bindTx: bind.hash,
    mode: "Bound",
    wasmSha256: wasmHash,
    registry: registry.contractId,
    auditorId: AUDITOR_ID,
    token: token.contractId,
    guardians: cards.map((c, i) => ({ index: i + 1, address: c.address, x25519: `x25519:${toHex(c.x25519)}`, label: `runner ${i + 1}` })),
    labels: {},
    sealedDocuments: {},
  };
  link("the instance file, announced on this machine's own account", (await announceBlob(me, "setup", file)).hash);
  const chain = new WarrantClient(d.contractId, d.tx.ledger);
  const gk = await until("the group key and its proof of possession", async () => {
    await failed();
    const k = await chain.groupKey();
    return k?.inRegistry ? k : null;
  }, { timeoutMs: 10 * MIN, say });
  const inRegistry = await registryKey(registry.contractId, AUDITOR_ID);
  if (!inRegistry || toHex(inRegistry) !== toHex(gk.key)) throw new Stop("the registry does not hold the key the guardians made");
  say(`the guardians' key is in the registry: ${toHex(gk.key).slice(0, 16)}...`);

  say(`5. a confidential transfer of ${xlm(AMOUNT)} XLM, encrypted to that key`);
  const authority = createAuthority(join(m.dir, "authority"), AUTHORITY_LABEL);
  const [aliceKey, bobKey] = [Keypair.random(), Keypair.random()];
  const accounts = [aliceKey.publicKey(), bobKey.publicKey(), authority.address];
  link("accounts of the sender, the recipient and the authority", (await submitClassic(me, accounts.map((destination) => Operation.createAccount({ destination, startingBalance: "1000" })), "create accounts")).hash);
  const client = sdkClient({ token: token.contractId, verifier: DEFAULT_VERIFIER, registry: registry.contractId });
  const alice = wallet("alice", aliceKey, token.contractId);
  const bob = wallet("bob", bobKey, token.contractId);
  for (const w of [alice, bob]) {
    await again(`registering ${w.name}`, async () => {
      if ((await registeredUnder(client, w)) === null) link(`${w.name} registers under auditor id 0`, (await register(client, w, AUDITOR_ID)).hash);
    }, say);
  }
  const purse = engine(client, alice, token.ledger, m.dir);
  await again("the deposit", async () => {
    if ((await purse.sync()).spendable.v >= DEPOSIT) return;
    link(`alice deposits ${xlm(DEPOSIT)} XLM`, await deposit(client, alice, DEPOSIT));
    link("alice merges it into her spendable balance", await merge(client, alice));
  }, say);
  const from = (await rpcServer().getLatestLedger()).sequence;
  const sent = await again("the transfer", async () => {
    // A transfer whose answer was lost is looked for before another one is sent.
    const seen = await fetchEvents(client, { startLedger: from, contractId: token.contractId, pageLimit: 200 });
    const mine = seen.events.find((e) => e.type === "transfer" && e.from === alice.address);
    return mine ? mine.txHash : (await transfer(client, alice, purse, bob, AMOUNT)).hash;
  }, say);
  await waitForTx(sent);
  link("alice sends bob a hidden amount", sent);
  const walletBalance = (await again("the sender's wallet", async () => {
    const s = await spendable(purse);
    if (s.v >= DEPOSIT) throw new Error("the wallet does not show the transfer yet");
    return s;
  }, say)).v;

  say("6. a warrant for that transfer");
  const reg = await registerAuthority(chain, authority);
  if (reg) link(`the authority ${authority.address} registers, with a proof of possession of its key; the two guardians endorse it when they approve`, reg.hash);
  const transfers = new RpcTransferLookup(token.contractId);
  const items = await again("reading the transfer", () => scopeFromTransfers(transfers, [{ txHash: fromHex(sent) }]), say);
  const w = await openWarrant(chain, authority, { items, checked: true, legalText: LEGAL_TEXT, noticeIn: NOTICE_IN, expiresIn: EXPIRES_IN });
  link(`checked warrant ${w.id} opened: the contract will verify each guardian's part when it is posted; guardians can answer until ${new Date(w.expiresAt * 1000).toISOString()}`, w.tx.hash);
  file = { ...recordOpened(file, authority, w), contract: d.contractId };
  link("the sealed order, announced on this machine's own account", (await announceBlob(me, "warrant", { id: w.id, authority: authority.address, file } satisfies WarrantNote)).hash);
  await until(`the deliveries of guardians ${APPROVERS.join(" and ")}`, async () => {
    const now = await chain.warrant(w.id);
    if (now && now.delivered.length >= 2) return true;
    await failed();
    if ((await chain.now()) > w.expiresAt) throw new Stop(`warrant ${w.id} expired with ${now?.delivered.length ?? 0} deliveries`);
    return null;
  }, { timeoutMs: 10 * MIN, say });

  say("7. the authority opens the amount");
  const result = await again("opening the deliveries", () => openResult(chain, authority, transfers, w.id), say);
  const ev = result.events[0]!;
  say(`the authority reads ${xlm(ev.amount)} XLM, and ${xlm(ev.senderBalance)} XLM left to the sender (parts of guardians ${ev.used.join(" and ")})`);
  say(`the sender's wallet says ${xlm(AMOUNT)} XLM sent and ${xlm(walletBalance)} XLM left`);
  if (ev.amount !== AMOUNT || ev.senderBalance !== walletBalance || !ev.cTransferOk || !ev.channelsAgree) throw new Stop("the opened amount is not what the sender's wallet says");
  say("THE SAME AMOUNT");

  say("8. the notice date: the authority reveals which transfer it asked for (the parts are public since they were posted)");
  await until("the notice date", async () => ((await chain.now()) > w.noticeAt ? true : null), { timeoutMs: 10 * MIN, say });
  const trail = await again("publishing the trail", () => publishTrail(chain, authority, w.id), say);
  for (const t of trail) link("published", t.hash);
  const orders = await publishableOrders(chain, authority, parseInstance(file, "this run") as DeployedInstance, w.id);
  file = { ...withPublishedDocuments(file, orders.documents), contract: d.contractId };

  const inst = parseInstance(file, "this run") as DeployedInstance;
  const names = new Map([[me.publicKey(), "coordinator"], [authority.address, "authority"], ...inst.guardians.map((g): [string, string] => [g.address, `guardian ${g.index}`])]);
  const transactions = await until("every transaction of the contract in the RPC's events", () => contractTransactions(inst, names), { timeoutMs: 5 * MIN, say });
  const record = parseRecord({
    ...file,
    guardians: file.guardians!,
    machines: {
      version: 1,
      run: { repository: m.run.repository, id: m.run.runId, attempt: m.run.attempt, url: o.url, commit: o.commit },
      board,
      startedAt,
      finishedAt: new Date().toISOString(),
      systems: cards.map((c, i) => ({ index: i + 1, address: c.address, os: c.os })),
      coordinator: me.publicKey(),
      authority: authority.address,
      warrant: w.id,
      opened: { transfer: sent, amount: ev.amount.toString(), senderBalance: ev.senderBalance.toString(), walletAmount: AMOUNT.toString(), walletBalance: walletBalance.toString() },
      transactions,
    },
  } satisfies MachinesRecord, "this run");
  writeFileSync(o.out, `${JSON.stringify(record, null, 2)}\n`);
  const summary = summaryMarkdown(record);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join("\n")}\n`);
  say("");
  for (const l of summary) say(l);
  await announce(me, [statusEntry(DONE)]).catch((err: unknown) => say(`the last announcement did not go through: ${errorMessage(err)}`));
}

/** The registry build of issue #983 is installed and live: as it is, restored, or uploaded. */
async function registryWasm(signer: Keypair): Promise<void> {
  if (await wasmInstalled(REGISTRY.sha256)) return;
  await restoreEntries(signer, [codeKey(REGISTRY.sha256)]).catch(() => null);
  if (await wasmInstalled(REGISTRY.sha256)) return;
  const wasm = readFileSync(join(REPO_ROOT, REGISTRY.path));
  if (sha256hex(wasm) !== REGISTRY.sha256) throw new Stop(`${REGISTRY.path} is not the build it is named after`);
  await submitOp(signer, Operation.uploadContractWasm({ wasm }), "upload the registry wasm");
}

/** What each transaction of the contract is and who sent it, read back from the RPC; null while a delivery or a publication is not there yet. */
async function contractTransactions(inst: DeployedInstance, names: ReadonlyMap<string, string>): Promise<MachineTx[] | null> {
  const reader = new LiveReader(infoOf(inst));
  const { events } = await reader.events(inst.deployedLedger);
  const out: MachineTx[] = [];
  for (const hash of new Set(events.map((e) => e.txHash))) {
    const tx = await reader.tx(hash);
    if (!tx) return null;
    const d = describeEnvelope(tx.envelopeXdr);
    if (d.contract === inst.contract) out.push({ hash, ledger: tx.ledger, who: names.get(d.source) ?? "another account", source: d.source, fn: d.fn, envelope: tx.envelopeXdr.toXDR("base64") });
  }
  return wholeRun(out.map((t) => t.fn)) ? out : null;
}

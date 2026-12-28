/**
 * npm run demo: the whole Warrant story on the Stellar testnet, end to end.
 *
 *   npm run demo                       run (or resume) the demo; state in .warrant-demo/ (about 8 min)
 *   npm run demo -- --full             also the authority's extension, approved by two guardians,
 *                                      challenge_point and challenge_item (about 10 min)
 *   npm run demo -- --ordinary         the shorter story with one ordinary warrant (about 6 min)
 *   npm run demo -- --rogue label      guardian 2 smuggles an out-of-scope label instead
 *   npm run demo -- --fresh            start over in a new folder (the old one is kept)
 *   npm run demo -- --offline [--fast] replay the recorded run in fixtures/demo/, no network
 *   npm run demo -- --record           copy a finished demo into fixtures/demo/ (public files only)
 *
 * Three guardians (each with its own WARRANT_HOME, driven by the real
 * `npm run guardian` commands), an issuer with OpenZeppelin's confidential
 * token, Alice and Bob, an authority. Guardian 2 is dishonest on purpose and
 * guardian 3 stays offline. The first warrant is a checked one: guardian 2's
 * wrong part is refused when it is posted, and the authority opens the amount
 * from parts the contract verified. The second is an ordinary one, where the
 * same guardian hides an extra transfer in a sealed delivery: it is caught,
 * and suspended, at publication. Run it again after an interruption: it continues,
 * with a fresh warrant if the one it opened expired in the meantime.
 */

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createInterface } from "node:readline";

import { Asset, Keypair, Operation, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  RpcTransferLookup,
  TESTNET,
  WarrantClient,
  accountExists,
  addrVal,
  bytesVal,
  errorMessage,
  explorerAccount,
  explorerContract,
  explorerTx,
  fundWithFriendbot,
  grantManager,
  deployWarrant,
  invokeContract,
  parseCard,
  registryKey,
  rpcServer,
  parseInstance,
  saveInstance,
  submitClassic,
  tokenPins,
  u32Val,
  waitForTx,
  withPublishedDocuments,
  type DeployedInstance,
  type InstanceFile,
} from "@warrant/chain";
import { decodeScope, fromHex, instanceCtx, lagrangeAtZero, mul, networkId, openDelivery, openEnvelope, openPart, scopeEnvelopeInfo, openTransfer, opensCommitment, pointFromBytes, pointHex, pointToBytes as corePointToBytes, deliveryProofFromBytes, toHex } from "@warrant/core";
import { H, auditTransfer, auditTransferRecipientChannel, auditTransferSenderChannel, fetchEvents, pointToBytes, scalarMul } from "@warrant/confidential-token-sdk";

import {
  createAuthority,
  deliveredItems,
  openResult,
  openWarrant,
  publishTrail,
  publishableOrders,
  recordOpened,
  recordSealed,
  registerAuthority,
  requestExtension,
  scopeFromTransfers,
  type AuthorityIdentity,
} from "../../../cli/src/authority-core.js";
import { checkPublishedProofs } from "../../../cli/src/challenge.js";
import { evidenceChecks } from "../checks.js";
import { collect, namedGuardians } from "../collect.js";
import { evidenceFromOpening } from "../evidence.js";
import { refusedNote } from "../checked-checks.js";
import { factLines, pinnedBuilds } from "../facts.js";
import { REPO_ROOT, currentVerifier, deployContract, deployVerifier, demoDir, ensureWasm, saveVerifier, verifierHealthy, wasmBytes } from "../infra.js";
import { LiveReader } from "../live.js";
import { renderReport } from "../report.js";
import { toJsonText } from "../snapshot.js";
import { bold, checkLine, dim, duration, green, red, shortAddr, tally, xlm, yellow, type Sink } from "../ui.js";
import { recordFixtures, replay, FIXTURES, REPORT_PAGE } from "./offline.js";
import { FreshWarrantError, countdownLine, demoSteps, demoTiming, kindFlags, parseDemoOptions, resumeChoice, retryLine, savedKind, secondTiming, stoppedLine, type DemoKind, type DemoStep, type DemoTiming, type StepKey } from "./plan.js";
import { DEMO_PROFILE } from "./profile.js";
import type { RogueMode } from "./rogue.js";
import { demoKeys, forgetWarrant, loadState, runLogPath, saveState, statePath, type DemoState, type RunLine } from "./state.js";
import { closeProvers, deposit, engine, merge, register, registeredUnder, sdkClient, spendable, transfer, wallet } from "./wallets.js";


const TRANSFERS = [
  { label: "transfer 1: Alice to Bob, 25 XLM", amount: 250_000_000n, from: "alice" as const },
  { label: "transfer 2: Alice to Bob, 17.5 XLM", amount: 175_000_000n, from: "alice" as const },
  { label: "transfer 3: Carol (institutional) to Bob, 9.9 XLM", amount: 99_000_000n, from: "carol" as const },
];

const LEGAL_TEXT = "Example Court (testnet fiction), order 0001/2026: disclose the amount of transfer 1 between Alice and Bob. Demo only, not a real order.";
const AUTHORITY_LABEL = "Example Court (testnet fiction)";
const SECOND_TEXT = "Example Court (testnet fiction), order 0003/2026: disclose the amount of transfer 1 between Alice and Bob, asked again as an ordinary warrant. Demo only, not a real order.";
const EXTENSION_TEXT = "Example Court (testnet fiction), order 0002/2026: the investigation continues; the notice date of warrant 1 moves later. Demo only, not a real order.";
const PROFILE = DEMO_PROFILE;
const DEPOSIT = 500_000_000n;
const CAROL_DEPOSIT = 200_000_000n;

/** A path inside the repository as a relative one (logs carry no local path). */
const rel = (p: string): string => {
  const r = relative(REPO_ROOT, p);
  return r && !r.startsWith("..") ? r : p;
};

class Demo {
  readonly dir: string;
  s: DemoState;
  readonly keys;
  readonly log: RunLine[] = [];
  private step = 0;
  private readonly t0 = Date.now();
  private stepStart = Date.now();
  readonly steps: DemoStep[];

  constructor(dir: string, rogue: RogueMode, kind: DemoKind, private readonly out: Sink) {
    this.dir = dir;
    this.s = loadState(dir, rogue);
    const saved = savedKind(this.s) ?? kind;
    this.s.full = saved.full;
    this.s.ordinary = saved.ordinary;
    this.keys = demoKeys(dir);
    this.steps = demoSteps(saved);
  }

  get kind(): DemoKind {
    return { full: this.s.full === true, ordinary: this.s.ordinary !== false };
  }

  get timing() {
    return demoTiming(this.kind);
  }

  say(text = ""): void {
    this.out(text);
    // Colour codes are not kept in the recorded run.
    this.log.push({ t: Date.now() - this.t0, step: this.step, text: text.replace(/\x1b\[[0-9;]*m/g, "") });
  }

  link(label: string, hash: string): void {
    if (!this.s.txs.some((t) => t.hash === hash)) this.s.txs.push({ step: this.step, label, hash });
    this.save();
    this.say(`  ${label}`);
    this.say(`    ${dim(explorerTx(hash))}`);
  }

  save(): void {
    saveState(this.dir, this.s);
  }

  begin(key: StepKey): void {
    this.endStep();
    const n = this.steps.findIndex((s) => s.key === key) + 1;
    this.step = n;
    this.stepStart = Date.now();
    this.say("");
    this.say(bold(`[${n}/${this.steps.length}] ${this.steps[n - 1]!.title}`));
  }

  /**
   * Waits until the ledger clock passes `at`, with a countdown: on a terminal
   * one line counts down every second; otherwise a line every 15 s.
   */
  async waitForLedger(chain: WarrantClient, at: number, what: string): Promise<void> {
    let ledgerNow = await chain.now();
    if (ledgerNow > at) return;
    let base = Date.now();
    const tty = Boolean(process.stdout.isTTY) && this.live;
    this.say(dim(countdownLine(at - ledgerNow + 1, what)));
    let lastLine = Date.now();
    let lastLook = Date.now();
    for (;;) {
      const est = ledgerNow + Math.floor((Date.now() - base) / 1000);
      if (est > at || Date.now() - lastLook >= 10_000) {
        ledgerNow = await chain.now();
        base = Date.now();
        lastLook = Date.now();
        if (ledgerNow > at) break;
      }
      const left = at - Math.max(est, ledgerNow) + 1;
      if (tty) process.stdout.write(`\r${dim(countdownLine(left, what))}\u001b[K`);
      else if (Date.now() - lastLine >= 15_000) {
        this.say(dim(countdownLine(left, what)));
        lastLine = Date.now();
      }
      await sleep(1000);
    }
    if (tty) process.stdout.write("\r\u001b[K");
  }

  /** Whether lines go to this terminal (not to a test's sink). */
  live = true;

  endStep(): void {
    if (this.step === 0) return;
    const k = String(this.step);
    this.s.stepMs[k] = (this.s.stepMs[k] ?? 0) + (Date.now() - this.stepStart);
    this.save();
  }

  get home() {
    return {
      guardian: (i: number) => join(this.dir, `guardian-${i}`),
      authority: join(this.dir, "authority"),
      instance: join(this.dir, "instance.json"),
    };
  }

  /** Runs a real guardian command (`npm run guardian -- ...`) as guardian i. */
  guardian(i: number, args: string[], keep: (line: string) => boolean = () => true): Promise<number> {
    return this.child(i, ["packages/guardian/src/main.ts", ...args], `guardian ${i}`, keep);
  }

  child(i: number, argv: string[], tag: string, keep: (line: string) => boolean = () => true): Promise<number> {
    return new Promise((resolve) => {
      // The demo speaks English; its guardians too. They look at the chain every second instead of every 10 s.
      // Their folders are the demo's own throwaway ones: secret files in clear text, nothing in this computer's keystore.
      const env = { ...process.env, WARRANT_HOME: this.home.guardian(i), WARRANT_INSTANCE: this.home.instance, NO_COLOR: "1", WARRANT_LANG: "en", WARRANT_POLL_SECONDS: "1", WARRANT_KEYSTORE: "off" };
      const c = spawn(process.execPath, ["--import", "tsx", ...argv], { cwd: REPO_ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
      for (const stream of [c.stdout, c.stderr]) {
        createInterface({ input: stream }).on("line", (line) => {
          const t = line.trimEnd();
          if (t.trim() && keep(t)) this.say(`    ${dim(`${tag} |`)} ${t.trim()}`);
        });
      }
      c.on("close", (code) => resolve(code ?? 1));
    });
  }

  finish(): void {
    this.endStep();
    this.s.elapsedMs += Date.now() - this.t0;
    this.save();
  }

  get runMs(): number {
    return Date.now() - this.t0;
  }
}

// ---------------------------------------------------------------- helpers

async function createAccounts(funder: Keypair, targets: string[], startingBalance: string): Promise<string> {
  return (await submitClassic(funder, targets.map((t) => Operation.createAccount({ destination: t, startingBalance })), "create accounts")).hash;
}

async function latestLedger(): Promise<number> {
  return (await rpcServer().getLatestLedger()).sequence;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- steps

async function stepAccounts(d: Demo): Promise<void> {
  d.begin("accounts");
  const { issuer, alice, bob, carol } = d.keys;
  if (!(await accountExists(issuer.publicKey()))) {
    try {
      await fundWithFriendbot(issuer.publicKey());
    } catch (err) {
      throw new Error(`Friendbot did not fund the issuer (${errorMessage(err)}). Run npm run doctor, or npm run demo -- --offline to see a recorded run.`);
    }
  }
  d.say(`  issuer   ${issuer.publicKey()} funded by Friendbot`);
  d.say(`    ${dim(explorerAccount(issuer.publicKey()))}`);

  // The three guardians create their identities at the same time, each in its own folder.
  await Promise.all([1, 2, 3].filter((i) => !existsSync(join(d.home.guardian(i), "card.txt"))).map((i) => d.guardian(i, ["init", "--label", `demo guardian ${i}`], (l) => /testnet account|Friendbot/.test(l))));
  const auth = createAuthority(d.home.authority, AUTHORITY_LABEL);
  const cards = [1, 2, 3].map((i) => parseCard(readFileSync(join(d.home.guardian(i), "card.txt"), "utf8")));
  const missing: string[] = [];
  for (const a of [alice.publicKey(), bob.publicKey(), carol.publicKey(), auth.address, ...cards.map((c) => c.address)]) if (!(await accountExists(a))) missing.push(a);
  if (missing.length > 0) d.link(`created ${missing.length} account(s) from the issuer (Alice, Bob, Carol, the authority${missing.length > 4 ? ", guardians Friendbot missed" : ""})`, await createAccounts(issuer, missing, "100"));
  d.s.accounts = { issuer: issuer.publicKey(), alice: alice.publicKey(), bob: bob.publicKey(), carol: carol.publicKey(), authority: auth.address, guardians: cards.map((c) => c.address) };
  d.say(`  alice    ${alice.publicKey()}`);
  d.say(`  bob      ${bob.publicKey()}`);
  d.say(`  carol    ${carol.publicKey()} (an institutional account)`);
  d.say(`  authority ${auth.address} (${AUTHORITY_LABEL})`);
  cards.forEach((c, i) => d.say(`  guardian ${i + 1} ${c.address} (own WARRANT_HOME: ${join(".", "guardian-" + String(i + 1))})`));
  d.save();
}

async function stepIssuer(d: Demo): Promise<void> {
  d.begin("issuer");
  const issuer = d.keys.issuer;
  const me = issuer.publicKey();
  if (!d.s.verifier) {
    let v = currentVerifier(d.dir);
    const h = await verifierHealthy(v);
    if (!h.ok) {
      d.say(yellow(`  the shared verifier ${shortAddr(v)} is not usable: ${h.why}; deploying a new one with the same five keys`));
      v = await deployVerifier(issuer, (l) => d.say(`  ${l}`));
      saveVerifier(d.dir, v, `deployed by npm run demo on ${new Date().toISOString()}: ${h.why}`);
    }
    d.s.verifier = v;
    d.save();
  }
  d.say(`  verifier ${d.s.verifier}: OpenZeppelin v0.8.0, the five verification keys of the SDK, no admin`);
  for (const role of ["registry", "token"] as const) {
    const w = await ensureWasm(issuer, role);
    if (w.action !== "ok" && w.tx) d.link(`${role} wasm ${w.action} (sha256 ${w.sha256.slice(0, 16)}..., byte-identical to Remura's mainnet contracts)`, w.tx);
  }
  if (!d.s.registry) {
    const r = await deployContract(issuer, wasmBytes("registry").sha256, [addrVal(me), addrVal(me)], "deploy auditor registry");
    d.s.registry = r.contractId;
    d.link(`auditor registry deployed: ${r.contractId} (admin and manager: the issuer)`, r.tx);
  } else d.say(`  auditor registry ${d.s.registry}`);
  if (!d.s.token) {
    const compliance = xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("policy"), val: xdr.ScVal.scvVoid() }),
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("sac_passthrough"), val: nativeToScVal(false) }),
    ]);
    const underlying = Asset.native().contractId(TESTNET.passphrase);
    const t = await deployContract(issuer, wasmBytes("token").sha256, [addrVal(me), addrVal(underlying), addrVal(d.s.verifier!), addrVal(d.s.registry), compliance], "deploy confidential token");
    d.s.token = t.contractId;
    d.s.tokenLedger = t.ledger;
    d.link(`confidential token deployed over testnet XLM: ${t.contractId}`, t.tx);
  } else d.say(`  confidential token ${d.s.token}`);
  if (!d.s.oldKeySet) {
    const K0 = scalarMul(d.keys.oldAuditorKey, H);
    const have = await registryKey(d.s.registry!, 0);
    if (!have || toHex(have) !== toHex(pointToBytes(K0))) {
      const t = await invokeContract(issuer, d.s.registry!, "register_key", [u32Val(0), bytesVal(pointToBytes(K0)), addrVal(me)]);
      d.link("auditor id 0 = one key held by the issuer alone (how issuers run today)", t.hash);
    }
    d.s.oldKeySet = true;
    d.save();
  }
  if (!d.s.complianceKeySet) {
    const K1 = scalarMul(d.keys.complianceKey, H);
    const have = await registryKey(d.s.registry!, 1);
    if (!have || toHex(have) !== toHex(pointToBytes(K1))) {
      const t = await invokeContract(issuer, d.s.registry!, "register_key", [u32Val(1), bytesVal(pointToBytes(K1)), addrVal(me)]);
      d.link("auditor id 1 = the issuer's compliance desk key, for institutional accounts (it stays a single key)", t.hash);
    }
    d.s.complianceKeySet = true;
    d.save();
  }
  d.say(`    ${dim(explorerContract(d.s.token!))}`);
}

async function stepWallets(d: Demo): Promise<void> {
  d.begin("wallets");
  const client = sdkClient({ token: d.s.token!, verifier: d.s.verifier!, registry: d.s.registry! });
  d.s.wallets ??= { fromLedger: d.s.tokenLedger ?? (await latestLedger()) };
  d.save();
  const wallets = d.s.wallets;
  // Each account sends its own transactions, so the three join at the same time.
  await Promise.all(
    ([["alice", d.keys.alice, 0], ["bob", d.keys.bob, 0], ["carol", d.keys.carol, 1]] as const).map(async ([name, kp, id]) => {
      const w = wallet(name, kp, d.s.token!);
      const under = await registeredUnder(client, w);
      if (under === null) {
        const r = await register(client, w, id);
        d.link(`${name} registered under auditor id ${id}${id === 1 ? " (the compliance desk)" : ""} (register proof made locally in ${duration(r.proofMs)})`, r.hash);
      } else d.say(`  ${name} already registered under auditor id ${under}`);
      wallets[name] = true;
      d.save();
    }),
  );
  const fundAlice = async () => {
    if (wallets.funded) return;
    const alice = wallet("alice", d.keys.alice, d.s.token!);
    const e = engine(client, alice, wallets.fromLedger, d.dir);
    await e.sync();
    const st = await e.sync();
    if (st.spendable.v < DEPOSIT) {
      d.link(`alice deposits ${xlm(DEPOSIT)} XLM into her confidential balance (a public amount, like any on-ramp)`, await deposit(client, alice, DEPOSIT));
      d.link("alice merges it into her spendable balance", await merge(client, alice));
    }
    wallets.funded = true;
    d.save();
  };
  const fundCarol = async () => {
    if (wallets.carolFunded) return;
    const carol = wallet("carol", d.keys.carol, d.s.token!);
    const e = engine(client, carol, wallets.fromLedger, d.dir);
    const st = await e.sync();
    if (st.spendable.v < CAROL_DEPOSIT) {
      d.link(`carol deposits ${xlm(CAROL_DEPOSIT)} XLM and merges it`, await deposit(client, carol, CAROL_DEPOSIT));
      d.link("carol merges it into her spendable balance", await merge(client, carol));
    }
    wallets.carolFunded = true;
    d.save();
  };
  await Promise.all([fundAlice(), fundCarol()]);
  d.say("  from here on, amounts move encrypted: to the recipient's key and to each party's auditor key");
}

async function stepAdoption(d: Demo): Promise<void> {
  d.begin("adoption");
  const issuer = d.keys.issuer;
  if (!d.s.contract) {
    const w = await ensureWasm(issuer, "warrant");
    if (w.tx) d.link(`warrant wasm ${w.action} (sha256 ${w.sha256.slice(0, 16)}...)`, w.tx);
    const cards = [1, 2, 3].map((i) => parseCard(readFileSync(join(d.home.guardian(i), "card.txt"), "utf8")));
    const salt = randomBytes(32);
    const r = await deployWarrant(issuer, { wasmHash: w.sha256, registry: d.s.registry!, auditorId: 0, cards, profile: PROFILE, salt });
    d.s.contract = r.contractId;
    d.s.deployedLedger = r.tx.ledger;
    d.s.deployTx = r.tx.hash;
    d.s.wasmSha256 = w.sha256;
    const file: InstanceFile = {
      network: "testnet",
      networkPassphrase: TESTNET.passphrase,
      contract: r.contractId,
      note: "Demo instance of npm run demo (testnet).",
      deployedLedger: r.tx.ledger,
      deployTx: r.tx.hash,
      wasmSha256: w.sha256,
      registry: d.s.registry!,
      auditorId: 0,
      token: d.s.token!,
      guardians: cards.map((c, i) => ({ index: i + 1, address: c.address, x25519: `x25519:${toHex(c.x25519)}`, label: c.label ?? `demo guardian ${i + 1}` })),
      labels: { [d.s.accounts!.authority]: AUTHORITY_LABEL },
    };
    saveInstance(d.home.instance, file);
    d.link(`Countersign contract deployed: ${r.contractId} (no admin; 3 guardians, 2 needed; profile transparency)`, r.tx.hash);
  } else d.say(`  Countersign contract ${d.s.contract}`);
  const grant = async () => {
    if (d.s.granted) return;
    const t = await grantManager(issuer, d.s.registry!, d.s.contract!);
    d.s.granted = true;
    d.link("the issuer makes the Countersign contract a manager of the registry (one role grant, the only step it signs)", t.hash);
  };
  const chain = new WarrantClient(d.s.contract, d.s.deployedLedger);
  if (!d.s.keyReady) {
    d.say("  the three guardians run the key ceremony, each with npm run guardian -- next (DKG: the protocol never assembles the whole key), while the issuer grants the role:");
    // The grant lands long before the third confirmation (three rounds of the ceremony); if not, finalize_key below writes the key.
    const [codes] = await Promise.all([Promise.all([1, 2, 3].map((i) => d.guardian(i, ["next", "--wait", "15m"], (l) => !/^npm run guardian|^Next:/.test(l)))), grant()]);
    if (codes.some((c) => c !== 0)) throw new Error(`a guardian stopped during the key ceremony (exit codes ${codes.join(", ")}); run npm run demo again to continue`);
  } else await grant();
  let gk = await chain.groupKey();
  if (!gk) throw new Error("the key ceremony did not finish; run npm run demo again to continue");
  if (!gk.inRegistry) {
    d.link("finalize_key: the key was confirmed before the role grant landed; anyone writes it to the registry now", (await chain.finalizeKey(issuer, gk.epoch)).hash);
    gk = (await chain.groupKey())!;
  }
  const reg = await registryKey(d.s.registry!, 0);
  const same = reg !== null && toHex(reg) === toHex(gk.key);
  d.s.keyReady = true;
  d.save();
  const keyTx = await chain.keySetTx().catch(() => null);
  if (keyTx) d.link("the contract wrote the group key K into the registry (rotate_key of auditor id 0)", keyTx);
  d.say(`  registry get_key(0) == K ${pointHex(pointFromBytes(gk.key)).slice(0, 16)}...: ${same ? green("yes") : red("NO")}`);
  if (!same) throw new Error("the registry key is not the group key");
  d.say("  Alice and Bob did nothing: the same accounts, the same SDK; new transfers now encrypt to K");
}

async function findTransfer(d: Demo, from: string, fromLedger: number, skip: Set<string>): Promise<{ hash: string; ledger: number } | null> {
  const client = sdkClient({ token: d.s.token!, verifier: d.s.verifier!, registry: d.s.registry! });
  const res = await fetchEvents(client, { startLedger: fromLedger, contractId: d.s.token!, pageLimit: 200 });
  const ev = res.events.find((e) => e.type === "transfer" && e.from === from && e.to === d.keys.bob.publicKey() && !skip.has(e.txHash));
  return ev ? { hash: ev.txHash, ledger: ev.ledger } : null;
}

async function stepTransfers(d: Demo): Promise<void> {
  d.begin("transfers");
  const client = sdkClient({ token: d.s.token!, verifier: d.s.verifier!, registry: d.s.registry! });
  const alice = wallet("alice", d.keys.alice, d.s.token!);
  const carol = wallet("carol", d.keys.carol, d.s.token!);
  const bob = wallet("bob", d.keys.bob, d.s.token!);
  const e = engine(client, alice, d.s.wallets!.fromLedger, d.dir);
  const ec = engine(client, carol, d.s.wallets!.fromLedger, d.dir);
  const sendOne = async (i: number) => {
    const t = TRANSFERS[i]!;
    const rec = (d.s.transfers[i] ??= { label: t.label, amount: t.amount.toString(), from: t.from });
    const sender = t.from === "carol" ? carol : alice;
    if (!rec.hash && rec.pendingFrom !== undefined) {
      const found = await findTransfer(d, sender.address, rec.pendingFrom, new Set(d.s.transfers.map((x) => x.hash ?? "")));
      if (found) {
        rec.hash = found.hash;
        rec.ledger = found.ledger;
        d.say(dim(`  (found ${t.label.split(":")[0]} sent by the interrupted run)`));
      }
    }
    if (!rec.hash) {
      rec.pendingFrom = await latestLedger();
      d.save();
      const sent = await transfer(client, sender, t.from === "carol" ? ec : e, bob, t.amount);
      rec.hash = sent.hash;
      rec.ledger = (await waitForTx(sent.hash)).ledger;
      d.s.txs.push({ step: 5, label: t.label, hash: sent.hash });
      d.say(`  ${t.label} (transfer proof made locally in ${duration(sent.proofMs)})`);
      d.say(`    ${dim(explorerTx(sent.hash))}`);
    } else d.say(`  ${t.label}: ${dim(explorerTx(rec.hash))}`);
    if (rec.aliceBalanceAfter === undefined && i === 0) rec.aliceBalanceAfter = (await spendable(e)).v.toString();
    d.save();
  };
  for (let i = 0; i < TRANSFERS.length; i += 1) d.s.transfers[i] ??= { label: TRANSFERS[i]!.label, amount: TRANSFERS[i]!.amount.toString(), from: TRANSFERS[i]!.from };
  // Alice's two transfers one after the other (each spends her new balance); Carol's at the same time.
  await Promise.all([(async () => {
    await sendOne(0);
    await sendOne(1);
  })(), sendOne(2)]);
  d.say(`  Alice's own wallet after transfer 1: balance ${xlm(d.s.transfers[0]!.aliceBalanceAfter ?? "0")} XLM (only Alice can read this)`);
  d.say("  transfers 1 and 2 are encrypted to the quorum key (Alice and Bob are on id 0); transfer 3 to the compliance desk on Carol's side and to the quorum on Bob's");
  d.say("  on chain the amounts are ciphertexts; stellar.expert shows no amount");
}

async function stepWarrant(d: Demo): Promise<void> {
  d.begin("warrant");
  const chain = new WarrantClient(d.s.contract!, d.s.deployedLedger);
  const auth = createAuthority(d.home.authority, AUTHORITY_LABEL);
  if (!d.s.authorityRegistered) {
    const t = await registerAuthority(chain, auth);
    if (t) d.link(`authority registered with a proof of possession of its key (${AUTHORITY_LABEL}); guardians endorse it on first approval`, t.hash);
    d.s.authorityRegistered = true;
    d.save();
  }
  if (d.s.warrantId !== undefined) {
    // A run started again: a warrant that can no longer finish (expired before two deliveries, say) is left on chain and a fresh one opened.
    const choice = resumeChoice({ warrantId: d.s.warrantId, full: d.s.full, extensionApplied: d.s.extension?.applied }, await chain.warrant(d.s.warrantId), await chain.now());
    if (choice.action === "reopen") {
      d.say(yellow(`  ${choice.why}: opening a fresh warrant (the old one stays on chain, never opened)`));
      d.s = forgetWarrant(d.s);
      d.save();
    }
  }
  if (d.s.warrantId === undefined) {
    const o = await openDemoWarrant(d, chain, auth, { checked: !d.kind.ordinary, text: LEGAL_TEXT, timing: d.timing });
    d.s.warrantId = o.id;
    d.s.noticeAt = o.noticeAt;
    d.s.expiresAt = o.expiresAt;
    d.link(`${o.checked ? "checked warrant" : "warrant"} ${o.id} opened: scope = transfer 1, sealed to the guardians; approvals until ${clock(o.expiresAt)} UTC, notice date ${clock(o.noticeAt)} UTC`, o.tx.hash);
  } else d.say(`  warrant ${d.s.warrantId} is open (notice date ${clock(d.s.noticeAt!)} UTC)`);
  if (!d.kind.ordinary) d.say("  with it the authority published eight blinded points: the contract checks every part against them, and they show neither the transfer nor how many the warrant names");
  d.say(`  legal basis, sealed to each guardian until the notice date (only its salted commitment is on chain and in the instance file): "${LEGAL_TEXT}"`);
}

const clock = (unix: number): string => new Date(unix * 1000).toISOString().slice(11, 19);

/** Opens a warrant over transfer 1 and files its sealed order: only the commitment and one sealed copy per guardian (and the authority's) go into the instance file. */
async function openDemoWarrant(d: Demo, chain: WarrantClient, auth: AuthorityIdentity, o: { checked: boolean; text: string; timing: DemoTiming }) {
  const items = await scopeFromTransfers(new RpcTransferLookup(d.s.token!), [{ txHash: fromHex(d.s.transfers[0]!.hash!) }]);
  const w = await openWarrant(chain, auth, { items, checked: o.checked, legalText: o.text, noticeIn: o.timing.noticeIn, expiresIn: o.timing.expiresIn });
  saveInstance(d.home.instance, recordOpened(JSON.parse(readFileSync(d.home.instance, "utf8")) as InstanceFile, auth, w));
  return w;
}

/** Guardian 1 (honest): review, then approve and deliver. approve without a terminal acts only with the code its review shows (audit G7). */
async function honestGuardian(d: Demo, id: number): Promise<number> {
  let code: string | undefined;
  const r = await d.guardian(1, ["review", String(id)], (l) => {
    code = /approve \d+ --confirm ([0-9a-f]{8})/.exec(l)?.[1] ?? code;
    return true;
  });
  return r !== 0 ? r : d.guardian(1, ["approve", String(id), "--wait", "10m", ...(code ? ["--confirm", code] : [])], partLines());
}

/** Of the eight parts a guardian posts, every "part n of 8" line and only the last one's link: the transactions are all in the contract's events. */
function partLines(note: (line: string) => void = () => {}): (line: string) => boolean {
  let hide = false;
  return (l) => {
    note(l);
    const part = /part (\d+) of (\d+) checked and accepted/.exec(l);
    if (part) hide = part[1] !== part[2];
    else if (hide && /^\s*https?:\/\//.test(l)) return false;
    return true;
  };
}

/** Guardian 2 (dishonest on purpose), its own process with its own folder. */
function rogueGuardian(d: Demo, id: number, note?: (line: string) => void): Promise<number> {
  return d.child(2, ["packages/tools/src/demo/rogue-guardian.ts", String(id), "--mode", d.s.rogue, "--smuggle", `${d.s.transfers[1]!.hash!}:0`, "--wait", "600"], "guardian 2", partLines(note));
}

/** Runs the guardians that have not delivered yet; when one stops because the warrant expired, the next run opens a fresh one. */
async function guardiansAct(d: Demo, chain: WarrantClient, id: number, note?: (line: string) => void): Promise<void> {
  const w = (await chain.warrant(id))!;
  const jobs: Promise<number>[] = [];
  if (!w.delivered.includes(1)) jobs.push(honestGuardian(d, id));
  if (!w.delivered.includes(2)) jobs.push(rogueGuardian(d, id, note));
  const codes = await Promise.all(jobs);
  if (codes.every((c) => c === 0)) return;
  if (resumeChoice({ warrantId: id }, await chain.warrant(id), await chain.now()).action === "reopen") throw new FreshWarrantError(`warrant ${id} expired before two guardians delivered (exit codes ${codes.join(", ")}; a slow computer or a busy network)`);
  throw new Error(`a guardian failed (exit codes ${codes.join(", ")})`);
}

/** What the chain shows of an ordinary warrant's deliveries. */
async function sayDeliveries(d: Demo, chain: WarrantClient, id: number): Promise<void> {
  const w = (await chain.warrant(id))!;
  for (const g of w.delivered) {
    const rec = (await chain.delivery(id, g))!;
    const c = toHex(rec.bundleHash).slice(0, 16);
    if (rec.envelope.length > 0) d.say(`  guardian ${g}: delivery on chain, only a commitment ${c}... and a sealed envelope (${rec.envelope.length} bytes)`);
    else d.say(`  guardian ${g}: delivery on chain, a commitment ${c}...; its items were published at the notice date and the contract dropped the sealed copy`);
  }
  d.say(`  approvals ${JSON.stringify(w.approvals)}, decision ${w.decision}; nobody but the authority can open the envelopes`);
}

async function stepGuardians(d: Demo): Promise<void> {
  d.begin("guardians");
  const id = d.s.warrantId!;
  const chain = new WarrantClient(d.s.contract!, d.s.deployedLedger);
  if (d.kind.ordinary) {
    if (!d.s.decided) {
      d.say("  guardian 1 (honest) reviews the warrant, approves, then delivers its encrypted partial:");
      d.say(`  guardian 2 (${red("dishonest on purpose")}) approves and smuggles a partial for transfer 2 (mode ${d.s.rogue}):`);
      d.say("  guardian 3 stays offline: 2 of 3 is enough");
      await guardiansAct(d, chain, id);
      d.s.decided = true;
      d.save();
    }
    await sayDeliveries(d, chain, id);
    return;
  }
  if (!d.s.decided) {
    d.say("  guardian 1 (honest) reviews the warrant, approves, then posts its eight parts, one per blinded point:");
    d.say(`  guardian 2 (${red("dishonest on purpose")}) approves too, and first posts a part of transfer 2, which the warrant does not name:`);
    d.say("  guardian 3 stays offline: 2 of 3 is enough");
    let refused = false;
    await guardiansAct(d, chain, id, (l) => {
      if (/WRONG PART REFUSED/.test(l)) refused = true;
      const tx = /\/tx\/([0-9a-f]{64})/.exec(l)?.[1];
      if (refused && tx) {
        d.s.refusedPart ??= tx;
        refused = false;
      }
    });
    d.s.decided = true;
    d.save();
  }
  const w = (await chain.warrant(id))!;
  for (const g of w.delivered) d.say(`  guardian ${g}: ${(await chain.checkedDelivery(id, g))!.parts.length} parts on chain, each verified by the contract when it was posted`);
  if (d.s.refusedPart) d.say(`  guardian 2's wrong part: ${red("refused")}, the contract kept nothing, but the part stays in the failed transaction, where the authority can decrypt it (alone it opens nothing) ${dim(explorerTx(d.s.refusedPart))}`);
  d.say(`  approvals ${JSON.stringify(w.approvals)}, decision ${w.decision}; only the authority can decrypt the parts`);
}

/** The secret of transfer 1 the authority gets from the parts of a checked warrant, as openResult combines them. */
async function checkedSecret(chain: WarrantClient, auth: AuthorityIdentity, id: number, used: number[]) {
  const w = (await chain.warrant(id))!;
  const inst = instanceCtx(networkId(TESTNET.passphrase), chain.contractId);
  const scope = decodeScope(openEnvelope(auth.box, 3, await chain.envelope(id), scopeEnvelopeInfo(inst, w.authority, w.legalBasisHash, w.scopeHash)));
  const lam = lagrangeAtZero(used);
  const parts = await Promise.all(used.map(async (g) => mul(lam.get(g)!, openPart(auth.a, (await chain.checkedDelivery(id, g))!.parts.find((p) => p.slot === 0)!, scope.salt, 0))));
  return parts.reduce((a, b) => a.add(b));
}

/** What the authority finds in the sealed bundles of an ordinary warrant: each guardian's partial of transfer 1, and the smuggled one of transfer 2. */
async function sealedPartials(d: Demo, chain: WarrantClient, auth: AuthorityIdentity, id: number) {
  const transfers = new RpcTransferLookup(d.s.token!);
  const [t1, t2] = await Promise.all([0, 1].map(async (i) => (await transfers.transferAt({ txHash: fromHex(d.s.transfers[i]!.hash!), eventIndex: 0 }))!));
  const parts = new Map<number, ReturnType<typeof openDelivery>>();
  let smuggled: ReturnType<typeof openDelivery> | null = null;
  for (const g of (await chain.warrant(id))!.delivered) {
    // From the sealed bundle, or from the published items once the trail is out (a rerun of a finished demo).
    const items = (await deliveredItems(chain, auth, id, g))!;
    for (const it of items) {
      const P = openDelivery(auth.a, { index: g, U: pointFromBytes(it.u), V: pointFromBytes(it.v), proof: deliveryProofFromBytes(it.proof) });
      if (toHex(it.rE) === toHex(corePointToBytes(t1!.transfer.rE))) parts.set(g, P);
      if (toHex(it.rE) === toHex(corePointToBytes(t2!.transfer.rE))) smuggled = P;
    }
  }
  const used = [...parts.keys()].sort().slice(0, 2);
  const lam = lagrangeAtZero(used);
  const secret = mul(lam.get(used[0]!)!, parts.get(used[0]!)!).add(mul(lam.get(used[1]!)!, parts.get(used[1]!)!));
  const saySmuggled = () => {
    if (!smuggled) return;
    const any = [smuggled, mul(lam.get(2) ?? 1n, smuggled)].some((P) => {
      const o = openTransfer(P, t2!.transfer);
      return o.channelsAgree && opensCommitment(o.amount, o.rTransfer, t2!.cTransfer);
    });
    d.say(`  transfer 2 with guardian 2's smuggled partial: ${any ? red("OPENED") : green("fails")} (one partial is not enough: 2 of 3 are needed)`);
  };
  return { secret, saySmuggled };
}

/** The default run's second warrant, an ordinary one: what a sealed delivery lets a guardian hide until publication. */
async function stepSecond(d: Demo): Promise<void> {
  d.begin("second");
  const chain = new WarrantClient(d.s.contract!, d.s.deployedLedger);
  const auth = createAuthority(d.home.authority, AUTHORITY_LABEL);
  if (d.s.second) {
    const choice = resumeChoice({ warrantId: d.s.second.warrantId }, await chain.warrant(d.s.second.warrantId), await chain.now());
    if (choice.action === "reopen") {
      d.say(yellow(`  ${choice.why}: opening a fresh warrant (the old one stays on chain, never opened)`));
      delete d.s.second;
      d.save();
    }
  }
  if (!d.s.second) {
    const o = await openDemoWarrant(d, chain, auth, { checked: false, text: SECOND_TEXT, timing: secondTiming(d.s.noticeAt! - (await chain.now())) });
    d.s.second = { warrantId: o.id, noticeAt: o.noticeAt, expiresAt: o.expiresAt };
    d.link(`ordinary warrant ${o.id} opened over transfer 1, without blinded points: each guardian delivers one sealed bundle, which the contract cannot look into; notice date ${clock(o.noticeAt)} UTC`, o.tx.hash);
  }
  const second = d.s.second;
  const id = second.warrantId;
  if (!second.decided) {
    d.say(`  guardian 1 delivers honestly; guardian 2 (${red("dishonest on purpose")}) hides a partial for transfer 2 in its bundle (mode ${d.s.rogue}):`);
    await guardiansAct(d, chain, id);
    second.decided = true;
    d.save();
  }
  await sayDeliveries(d, chain, id);
  (await sealedPartials(d, chain, auth, id)).saySmuggled();
  d.say("  the contract accepted it, as it accepts any sealed bundle; it finds the extra item when the bundle is published, in the next step");
}

async function stepOpen(d: Demo): Promise<void> {
  d.begin("open");
  const id = d.s.warrantId!;
  const chain = new WarrantClient(d.s.contract!, d.s.deployedLedger);
  const transfers = new RpcTransferLookup(d.s.token!);
  const auth = createAuthority(d.home.authority, AUTHORITY_LABEL);
  const r = await openResult(chain, auth, transfers, id);
  const ev = r.events[0]!;
  d.s.opened = { amount: ev.amount.toString(), senderBalance: ev.senderBalance.toString(), used: ev.used, invalid: ev.invalid };
  d.save();
  for (const del of r.deliveries) d.say(`  guardian ${del.guardian}: ${d.kind.ordinary ? `${del.items} item(s) in its envelope, every delivery proof` : "its part for transfer 1, which the contract verified, and its proof recomputed here"} valid: ${del.proofsOk ? green("yes") : red("no")}`);
  d.say(`  combined guardians ${ev.used.join(" and ")} (Lagrange at zero); rejected items from guardian(s): ${ev.invalid.length ? ev.invalid.join(", ") : "none"}`);
  d.say(bold(`  transfer 1 opened: amount ${xlm(ev.amount)} XLM, Alice's balance after ${xlm(ev.senderBalance)} XLM`));
  d.say(`  the same five fields as the SDK's auditTransfer: amount, sender balance, sender blinding, r_transfer, channels agree (${ev.channelsAgree})`);
  d.say(`  amount and r_transfer open the on-chain commitment C_transfer: ${ev.cTransferOk ? green("yes") : red("NO")}`);
  const want = d.s.transfers[0]!.aliceBalanceAfter;
  d.say(`  equal to what Alice's own wallet shows (${xlm(want ?? "0")} XLM after sending 25 XLM): ${want === ev.senderBalance.toString() && ev.amount === TRANSFERS[0]!.amount ? green("yes") : red("NO")}`);
  if (!ev.cTransferOk || !ev.channelsAgree) throw new Error("the opening of transfer 1 does not check");

  // What the authority cannot open.
  const t2 = (await transfers.transferAt({ txHash: fromHex(d.s.transfers[1]!.hash!), eventIndex: 0 }))!;
  const t1 = (await transfers.transferAt(ev.event))!;
  const sealed = d.kind.ordinary ? await sealedPartials(d, chain, auth, id) : null;
  const S1 = sealed ? sealed.secret : await checkedSecret(chain, auth, id, ev.used);
  const with1 = openTransfer(S1, t2.transfer);
  d.say(`  transfer 2 with transfer 1's secret: ${with1.channelsAgree && opensCommitment(with1.amount, with1.rTransfer, t2.cTransfer) ? red("OPENED") : green("fails")} (each transfer has its own R_e; a warrant opens only its scope)`);
  sealed?.saySmuggled();
  const old = auditTransfer(d.keys.oldAuditorKey, t1.transfer);
  d.say(`  transfer 1 with the issuer's old single key: ${old.channelsAgree && old.amount === ev.amount ? red("OPENED") : green("fails")} (after adoption the issuer cannot read new transfers alone)`);

  // The compliance desk (auditor id 1, one key) reads Carol's side of transfer 3, and nothing on the quorum's side.
  const t3hash = d.s.transfers[2]?.hash;
  if (t3hash) {
    const t3 = (await transfers.transferAt({ txHash: fromHex(t3hash), eventIndex: 0 }))!;
    const snd = auditTransferSenderChannel(d.keys.complianceKey, t3.transfer);
    const right = snd.amount === TRANSFERS[2]!.amount;
    d.say(`  compliance desk (auditor id 1, its own single key) reads Carol's side of transfer 3: amount ${xlm(snd.amount)} XLM, Carol's balance after ${xlm(snd.senderBalance)} XLM ${right ? green("(right)") : red("(WRONG)")}`);
    const rcp = auditTransferRecipientChannel(d.keys.complianceKey, t3.transfer);
    const onT1 = auditTransfer(d.keys.complianceKey, t1.transfer).channelsAgree;
    d.say(`  the desk's key on Bob's side of transfer 3 (under the quorum): ${opensCommitment(rcp.amount, rcp.rTransfer, t3.cTransfer) ? red("OPENED") : green("fails")}; on transfer 1: ${onT1 ? red("OPENED") : green("fails")}`);
    if (!right) throw new Error("the compliance desk could not read Carol's side of transfer 3");
  }

  const bundles: Record<string, string> = {};
  // An ordinary delivery has a commitment to name; the parts of a checked one are on chain as they are.
  if (d.kind.ordinary) for (const g of ev.used) bundles[String(g)] = toHex((await chain.delivery(id, g))!.bundleHash);
  const evidence = evidenceFromOpening(d.s.contract!, id, ev, bundles);
  writeFileSync(join(d.dir, `evidence-warrant-${id}.json`), `${JSON.stringify(evidence, null, 2)}\n`);
  d.say(`  evidence package for the court written: evidence-warrant-${id}.json (amount, r_transfer, deliveries used; no secret key)`);
}

async function stepNotice(d: Demo): Promise<void> {
  d.begin("notice");
  const id = d.s.warrantId!;
  const chain = new WarrantClient(d.s.contract!, d.s.deployedLedger);
  const lateAt = d.s.noticeAt! + PROFILE.grace;
  if (!d.s.lateFlagged) {
    d.say(`  nobody publishes at the notice date (${new Date(d.s.noticeAt! * 1000).toISOString().slice(11, 19)} UTC) on purpose: after ${PROFILE.grace} s of grace the contract calls it LATE`);
    await d.waitForLedger(chain, lateAt, `the notice date plus ${PROFILE.grace} s of grace`);
    const st = await chain.status(id);
    d.say(`  nobody published at the notice date: the contract computes ${yellow(st.state)} by itself`);
    try {
      const t = await chain.flagLate(d.keys.issuer, id);
      d.link("anyone may record it: flag_late (here the issuer)", t.hash);
    } catch (err) {
      d.say(dim(`  flag_late: ${errorMessage(err)}`));
    }
    d.s.lateFlagged = true;
    d.save();
  }
  if (!d.s.published) {
    const auth = createAuthority(d.home.authority, AUTHORITY_LABEL);
    const txs = await publishTrail(chain, auth, id);
    for (const [i, t] of txs.entries()) d.link(i === 0 ? `the authority reveals the scope of warrant ${id} (it matches the scope_hash committed at opening${d.kind.ordinary ? "" : "; its parts have been public since they were posted, so nothing else is left to publish"})` : `the authority publishes delivery ${i} of the warrant (bundle checked against its commitment)`, t.hash);
    d.s.published = true;
    d.save();
  }
  const second = d.s.second;
  if (second && !second.published) {
    await d.waitForLedger(chain, second.noticeAt, `the notice date of warrant ${second.warrantId}`);
    const txs = await publishTrail(chain, createAuthority(d.home.authority, AUTHORITY_LABEL), second.warrantId);
    for (const [i, t] of txs.entries()) d.link(i === 0 ? `the authority reveals the scope of warrant ${second.warrantId}` : `the authority publishes delivery ${i} of warrant ${second.warrantId} (bundle checked against its commitment)`, t.hash);
    second.published = true;
    d.save();
  }
  const ids = [id, ...(second ? [second.warrantId] : [])];
  if (!d.s.textsPublished) {
    // The order texts become public now, with the salts that open their commitments on chain.
    const auth = createAuthority(d.home.authority, AUTHORITY_LABEL);
    let n = 0;
    for (const w of ids) {
      const inst = parseInstance(JSON.parse(readFileSync(d.home.instance, "utf8")), d.home.instance) as DeployedInstance;
      const texts = await publishableOrders(chain, auth, inst, w);
      saveInstance(d.home.instance, withPublishedDocuments(inst.file, texts.documents));
      n += texts.documents.length;
    }
    d.say(`  the authority publishes ${n} order text(s) with their salts in the instance file; anyone checks them against the commitments on chain`);
    d.s.textsPublished = true;
    d.save();
  }
  for (const w of ids) for (const x of await chain.violations(w)) d.say(red(`  violation recorded by the contract${second ? ` in warrant ${w}` : ""}: ${x.kind} by guardian ${x.guardian} (item ${x.slot})`));
  const gs = await chain.guardians();
  for (const g of gs) if (g.suspended) d.say(red(`  guardian ${g.index} is suspended on chain: it can no longer vote or deliver`));
  for (const w of ids) d.say(`  warrant ${w}: ${(await chain.status(w)).state}`);
}

/** --full: the authority asks to move the notice date under a new order; guardians 3 and 1 approve it with npm run guardian -- extend. */
async function stepExtension(d: Demo): Promise<void> {
  d.begin("extension");
  const id = d.s.warrantId!;
  const chain = new WarrantClient(d.s.contract!, d.s.deployedLedger);
  const auth = createAuthority(d.home.authority, AUTHORITY_LABEL);
  if (!d.s.extension && (await chain.now()) >= d.s.noticeAt!) throw new FreshWarrantError(`the first notice date of warrant ${id} passed before the extension was asked for`);
  if (!d.s.extension) {
    const r = await requestExtension(chain, auth, id, { orderText: EXTENSION_TEXT, noticeAt: d.s.noticeAt! + d.timing.extendBy });
    saveInstance(d.home.instance, recordSealed(JSON.parse(readFileSync(d.home.instance, "utf8")) as InstanceFile, auth, r.orderHash, r.orderDocument));
    d.s.extension = { newNoticeAt: r.newNoticeAt, previousNoticeAt: d.s.noticeAt!, applied: false };
    d.link(`request_extension: the authority asks to move the notice date from ${new Date(d.s.noticeAt! * 1000).toISOString().slice(11, 19)} to ${new Date(r.newNoticeAt * 1000).toISOString().slice(11, 19)} UTC under a new order (sealed to each guardian; only its salted commitment on chain)`, r.tx.hash);
  }
  d.say(`  new order: "${EXTENSION_TEXT}"`);
  if (!d.s.extension.applied) {
    d.say("  guardian 3 comes online: it reviews the request (new date, order text against its hash) and approves; guardian 1 approves too; the second vote applies it");
    for (const g of [3, 1]) {
      const w = (await chain.warrant(id))!;
      if (w.noticeAt === d.s.extension.newNoticeAt) break;
      // extend without a terminal acts only with the code its review shows (audit G7); that review is not repeated here.
      let confirm: string | undefined;
      await d.guardian(g, ["review", String(id)], (l) => {
        confirm = /extend \d+ --confirm ([0-9a-f]{8})/.exec(l)?.[1] ?? confirm;
        return false;
      });
      const code = await d.guardian(g, ["extend", String(id), ...(confirm ? ["--confirm", confirm] : [])], (l) => !/^npm run guardian|^\s*$/.test(l));
      if (code !== 0) throw new Error(`guardian ${g} could not approve the extension (exit code ${code}); run npm run demo -- ${kindFlags(d.kind)} again to continue`);
    }
    const w = (await chain.warrant(id))!;
    if (w.noticeAt !== d.s.extension.newNoticeAt) throw new Error("the extension was not applied");
    d.s.noticeAt = w.noticeAt;
    d.s.extension.applied = true;
    d.save();
  }
  const ext = (await chain.extensions(id)).at(-1);
  d.say(`  notice date on chain is now ${new Date(d.s.noticeAt! * 1000).toISOString().slice(11, 19)} UTC${ext ? `, approved by guardians [${ext.approvers.join(",")}]` : ""}; the guardians still cannot publish before it`);
}

/** --full: anyone (here Bob) makes the contract recompute a published delivery proof: challenge_item. */
async function stepChallenge(d: Demo): Promise<void> {
  d.begin("challenge");
  const id = d.s.second?.warrantId ?? d.s.warrantId!;
  const chain = new WarrantClient(d.s.contract!, d.s.deployedLedger);
  if (d.s.second) {
    if (!d.s.pointChallenge) {
      const p = await chain.challengePoint(d.keys.bob, d.s.warrantId!, 0);
      d.s.pointChallenge = { slot: 0, valid: p.valid, hash: p.hash, instructions: p.instructions };
      d.link(`challenge_point(warrant ${d.s.warrantId}, slot 0) sent by Bob: the contract recomputes the blinded point from the revealed scope (${(p.instructions / 1e6).toFixed(1)}M of the 400M instruction limit)`, p.hash);
    }
    d.say(`  result on chain: the point ${d.s.pointChallenge.valid ? green("is the scope's") : red("is NOT the scope's, recorded against the authority")}`);
  }
  const checked = await checkPublishedProofs(chain, id);
  for (const c of checked) d.say(`  guardian ${c.guardian}, item ${c.slot}: delivery proof checked off chain (free): ${c.valid ? green("valid") : red("INVALID")}`);
  if (!d.s.challenge) {
    const target = checked.find((c) => c.guardian === 1) ?? checked[0];
    if (!target) throw new Error("no published item to challenge");
    const tx = await chain.challengeItem(d.keys.bob, id, target.guardian, target.slot);
    d.s.challenge = { guardian: target.guardian, slot: target.slot, valid: tx.valid, hash: tx.hash, instructions: tx.instructions };
    d.link(`challenge_item(guardian ${target.guardian}, item ${target.slot}) sent by Bob: the contract recomputes the proof on chain (${(tx.instructions / 1e6).toFixed(1)}M of the 400M instruction limit)`, tx.hash);
  }
  const c = d.s.challenge;
  d.say(`  result on chain: the proof is ${c.valid ? green("valid") : red("INVALID")}; ${c.valid ? "no violation (a wrong proof would be recorded as BadProof and suspend the guardian)" : "BadProof recorded, the guardian is suspended"}`);
}

async function stepVerify(d: Demo): Promise<void> {
  d.begin("verify");
  const inst = JSON.parse(readFileSync(d.home.instance, "utf8")) as InstanceFile;
  const info = {
    contract: d.s.contract!,
    registry: d.s.registry!,
    auditorId: 0,
    token: d.s.token!,
    deployedLedger: d.s.deployedLedger!,
    deployTx: d.s.deployTx!,
    wasmSha256: d.s.wasmSha256!,
    guardians: namedGuardians((inst.guardians ?? []).map((g) => ({ ...g, label: g.label ?? `guardian ${g.index}` })))!,
    labels: { ...(inst.labels ?? {}), [d.s.accounts!.issuer]: "issuer", [d.s.accounts!.alice]: "Alice", [d.s.accounts!.bob]: "Bob", ...(d.s.accounts!.carol ? { [d.s.accounts!.carol]: "Carol" } : {}) },
    documents: inst.documents ?? {},
    sealedDocuments: inst.sealedDocuments ?? {},
    publishedDocuments: inst.publishedDocuments ?? {},
  };
  const snap = await collect(new LiveReader(info), info, {
    transfers: d.s.transfers.map((t, i) => ({ event: { txHash: t.hash!, eventIndex: 0 }, label: `transfer ${i + 1} (${t.label.split(": ")[1]})` })),
    knownTxs: d.s.txs.map((t) => ({ hash: t.hash, label: t.label })),
  });
  const snapText = toJsonText(snap);
  writeFileSync(join(d.dir, "snapshot.json"), snapText);
  const lines = factLines(snap, pinnedBuilds());
  const t = tally(lines);
  for (const l of lines.filter((x) => x.verdict === "warn" || x.verdict === "fail" || x.verdict === "unchecked")) d.say(checkLine(l));
  d.say(`  npm run verify recomputed ${t.ok + t.warn + t.fail} facts from public chain data: ${green(`${t.ok} ok`)}, ${t.warn ? yellow(`${t.warn} warnings`) : "0 warnings"} (${refusedNote(lines) ? "misbehaviour the contract recorded, or a part it refused" : "misbehaviour, correctly recorded"}), ${t.fail ? red(`${t.fail} FAIL`) : "0 FAIL"}`);
  const evPath = join(d.dir, `evidence-warrant-${d.s.warrantId}.json`);
  const ev = evidenceChecks(snap, JSON.parse(readFileSync(evPath, "utf8")), tokenPins(REPO_ROOT));
  d.say(`  the court's evidence package checked against the chain: ${ev.verdict === "ACCEPTED" ? green(ev.verdict) : red(ev.verdict)}`);
  const html = renderReport(snap, pinnedBuilds(), tokenPins(REPO_ROOT));
  writeFileSync(join(d.dir, "warrant-report.html"), html);
  d.say(`  audit report written: ${rel(join(d.dir, "warrant-report.html"))} (one file, opens offline)`);
  d.say(`  contract on stellar.expert: ${explorerContract(d.s.contract!)}`);
  // The search for refused parts asks Horizon, which nothing else here needs: with it away the line above says SKIP, and the rest stands.
  const unread = lines.filter((l) => l.verdict === "unchecked" && !l.text.startsWith("refused parts "));
  if (t.fail > 0 || unread.length > 0 || ev.verdict !== "ACCEPTED") throw new Error("the independent check failed");
  d.s.done = true;
  d.save();
}

// ---------------------------------------------------------------- main

async function main(): Promise<void> {
  const o = parseDemoOptions(process.argv.slice(2));
  if (o.offline) {
    process.exitCode = await replay({ fast: o.fast });
    return;
  }
  if (o.record) {
    recordFixtures(demoDir());
    process.stdout.write(`recorded ${rel(demoDir())} into ${rel(FIXTURES)} (run.json, snapshot.json, evidence.json) and ${rel(REPORT_PAGE)}\n`);
    return;
  }
  const dir = demoDir();
  // A demo folder holds one kind of run: asking for the other kind starts a new one (the old one is kept).
  const prev = existsSync(statePath(dir)) ? (JSON.parse(readFileSync(statePath(dir), "utf8")) as DemoState) : null;
  const kind: DemoKind = { full: o.full, ordinary: o.ordinary };
  const was = prev && savedKind(prev);
  const otherKind = was !== null && (was.full !== kind.full || was.ordinary !== kind.ordinary);
  if ((o.fresh || otherKind) && existsSync(dir)) {
    const old = `${dir}-${new Date().toISOString().replace(/[:.]/g, "")}`;
    renameSync(dir, old);
    process.stdout.write(`${otherKind ? `the demo in ${rel(dir)} is a ${kindFlags(was) || "default"} run; ` : ""}previous demo kept in ${old}\n`);
  }
  const d = new Demo(dir, o.rogue, kind, (l) => process.stdout.write(`${l}\n`));
  if (d.s.rogue !== o.rogue && d.s.warrantId !== undefined) d.say(yellow(`  (this demo already runs with --rogue ${d.s.rogue}; keeping it)`));
  else d.s.rogue = o.rogue;
  const wasDone = d.s.done === true;
  d.s.runs += 1;
  d.save();
  d.say(bold(`Countersign demo on the Stellar testnet${kindFlags(d.kind) ? ` (${kindFlags(d.kind)})` : ""}`));
  d.say(dim(`state in ${rel(dir)}; if anything stops, run the same command again and it continues (run ${d.s.runs})`));
  if (d.s.done) d.say(green("this demo already finished; showing the result again (npm run demo -- --fresh starts a new one)"));
  try {
    await stepAccounts(d);
    await stepIssuer(d);
    await stepWallets(d);
    await stepAdoption(d);
    await stepTransfers(d);
    await stepWarrant(d);
    await stepGuardians(d);
    await stepOpen(d);
    if (d.s.full) await stepExtension(d);
    if (!d.kind.ordinary) await stepSecond(d);
    await stepNotice(d);
    if (d.s.full) await stepChallenge(d);
    await stepVerify(d);
    d.finish();
    d.say("");
    d.say(bold(`done in ${duration(d.runMs)} (this run)${d.s.runs > 1 ? `; ${duration(d.s.elapsedMs)} over ${d.s.runs} runs` : ""}`));
    d.say(dim(`step times: ${Object.entries(d.s.stepMs).map(([k, v]) => `${k}: ${duration(v)}`).join(", ")}`));
  } catch (err) {
    d.finish();
    d.say(red(stoppedLine(err)));
    d.say(dim(retryLine(err, d.kind)));
    process.exitCode = 1;
  } finally {
    // The recorded run (for --offline) keeps every run that did work, in order; a rerun of a finished demo adds nothing.
    if (!wasDone) {
      const prev = existsSync(runLogPath(dir)) ? (JSON.parse(readFileSync(runLogPath(dir), "utf8")) as { lines: RunLine[] }).lines : [];
      const lines = prev.length ? [...prev, { t: 0, step: 0, text: `(run ${d.s.runs}: continuing where the previous run stopped)` }, ...d.log] : d.log;
      writeFileSync(runLogPath(dir), `${JSON.stringify({ startedAt: d.s.startedAt, runs: d.s.runs, totalMs: d.s.elapsedMs, lines }, null, 1)}\n`);
    }
    await closeProvers();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`error: ${errorMessage(err)}\n`);
  process.exitCode = 1;
});

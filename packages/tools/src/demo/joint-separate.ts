/**
 * npm run demo:joint -- --separate --record (testnet only, about 15 minutes):
 * the joint authority driven only by its real commands, in separate
 * processes. The requester's process runs `npm run authority` with a home
 * folder that holds the requester's key; the court's runs `npm run cosign`
 * with another that holds the court's. Each key is made by its own process,
 * and this script reads neither: it copies the once-signed file from one
 * folder to the other, as a person would send it.
 *
 * register, open, extend and publish all go through --handoff. The guardians,
 * the token and the transfer are this script's, on a fresh instance. The
 * warrant is a checked one, the default of npm run authority on this build:
 * its deliveries are public from the start, so publish hands off one file,
 * the reveal of the scope. It is
 * one computer: two processes and two folders, not two machines. The result
 * goes into the `separate` part of reference/joint-testnet.json.
 */

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Keypair, type Transaction } from "@stellar/stellar-sdk";
import {
  RpcTransferLookup,
  TESTNET,
  WarrantClient,
  deployWarrant,
  describeCall,
  grantManager,
  loadInstance,
  parseCard,
  parseCosignFile,
  popBindings,
  readAccountSigners,
  saveInstance,
  waitForTx,
  warrantPins,
} from "@warrant/chain";
import { toHex } from "@warrant/core";

import { handoffPath } from "../../../cli/src/cosign.js";
import { approveAndDeliver, approveExtension, dkgStep, guardianContext, runNext, type GuardianContext } from "../../../guardian/src/guardian.js";
import { initIdentity, type Identity } from "../../../guardian/src/identity.js";
import { REPO_ROOT, wasmBytes } from "../infra.js";
import { jointLiveChecks, jointRecordChecks, jointRecordPath, liveJointReader, publishHandOffs, readJointRecord, type SeparateRun } from "../joint-record.js";
import { bold, checkLine, dim, xlm } from "../ui.js";
import { DEMO_PROFILE } from "./profile.js";
import { deposit, engine, merge, register, sdkClient, transfer, wallet } from "./wallets.js";

const AMOUNT = 125_000_000n;
const say = (s = "") => process.stdout.write(`${s}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface SharedSteps {
  fund: (address: string) => Promise<"funded" | "existed">;
  deployStack: (issuer: Keypair) => Promise<{ verifier: string; registry: string; token: string; tokenLedger: number }>;
}

/** One process of one party: its own home folder, and nothing about the other's in its environment. */
class Party {
  constructor(
    readonly name: string,
    readonly home: string,
    private readonly entry: string,
    private readonly instance: string,
  ) {
    mkdirSync(home, { recursive: true });
  }

  run(args: string[]): Promise<{ code: number | null; text: string }> {
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("WARRANT_")));
    // The file the npm script runs, started without npm.
    const c = spawn(process.execPath, ["--import", "tsx", this.entry, ...args], { cwd: REPO_ROOT, env: { ...env, WARRANT_HOME: this.home, WARRANT_INSTANCE: this.instance, NO_COLOR: "1" }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    say(dim(`  ${this.name} (process ${c.pid}): ${args.map((a) => (a.length > 70 ? `${a.slice(0, 20)}...` : a)).join(" ")}`));
    let text = "";
    for (const s of [c.stdout, c.stderr]) s.on("data", (b: Buffer) => (text += b.toString("utf8")));
    return new Promise((resolve, reject) => {
      c.on("error", reject);
      c.on("close", (code) => resolve({ code, text }));
    });
  }

  async ok(args: string[]): Promise<string> {
    const r = await this.run(args);
    if (r.code !== 0) throw new Error(`${this.name}: ${args[0]} ended with ${r.code}: ${r.text.trim()}`);
    return r.text;
  }

  /** The secret files of this home, by name only. */
  keyFiles(): string[] {
    return readdirSync(this.home).filter((f) => ["authority.json", "cosigner.json", "identity.json"].includes(f));
  }
}

export async function runSeparate(tmp: string, shared: SharedSteps): Promise<void> {
  const committed = readJointRecord(jointRecordPath());
  say(bold("npm run demo:joint -- --separate: the authority's commands, the requester and the court in two processes (testnet)"));

  // ------------------------------------------------------------ the instance, its guardians and a transfer
  const [issuer, aliceKey, bobKey] = [Keypair.random(), Keypair.random(), Keypair.random()];
  const homes = [1, 2, 3].map((i) => join(tmp, `guardian-${i}`));
  for (const k of [issuer, aliceKey, bobKey]) await shared.fund(k.publicKey());
  const ids: Identity[] = [];
  for (const [i, h] of homes.entries()) {
    const r = await initIdentity(h, { label: `joint demo guardian ${i + 1}`, fund: shared.fund });
    if (r.funding instanceof Error) throw r.funding;
    ids.push(r.identity);
  }
  const stack = await shared.deployStack(issuer);
  const cards = homes.map((h) => parseCard(readFileSync(join(h, "card.txt"), "utf8")));
  const wasmSha256 = wasmBytes("warrant").sha256;
  const d = await deployWarrant(issuer, { wasmHash: wasmSha256, registry: stack.registry, auditorId: 0, cards, profile: DEMO_PROFILE, salt: randomBytes(32) });
  await grantManager(issuer, stack.registry, d.contractId);
  say(`  Countersign deployed: ${d.contractId}`);
  const instancePath = join(tmp, "instance.json");
  saveInstance(instancePath, {
    network: "testnet",
    networkPassphrase: TESTNET.passphrase,
    contract: d.contractId,
    note: "npm run demo:joint -- --separate instance (testnet).",
    deployedLedger: d.tx.ledger,
    deployTx: d.tx.hash,
    wasmSha256,
    registry: stack.registry,
    auditorId: 0,
    token: stack.token,
    guardians: cards.map((c, i) => ({ index: i + 1, address: c.address, x25519: `x25519:${toHex(c.x25519)}`, label: `joint demo guardian ${i + 1}` })),
    labels: {},
    documents: {},
  });
  const chain = new WarrantClient(d.contractId, d.tx.ledger);
  const pins = warrantPins(REPO_ROOT);
  /** The guardians read the instance file again each time: the authority's --record files the sealed orders there. */
  const guardians = async (): Promise<GuardianContext[]> => {
    const instance = loadInstance(instancePath);
    if (!instance.deployed) throw new Error("the instance file names no contract");
    const out: GuardianContext[] = [];
    for (const [i, identity] of ids.entries()) out.push(await guardianContext({ home: homes[i]!, identity, instance, chain, transfers: new RpcTransferLookup(stack.token), pinnedWasm: pins.map((p) => p.sha256), popBindings: popBindings(pins) }));
    return out;
  };
  const sdk = sdkClient(stack);
  const [alice, bob] = [wallet("alice", aliceKey, stack.token), wallet("bob", bobKey, stack.token)];
  const ceremony = async () => {
    const ctxs = await guardians();
    for (let round = 0; round < 20; round += 1) {
      let done = true;
      for (const c of ctxs) if ((await dkgStep(c)).kind !== "done") done = false;
      if (done) return;
      await sleep(1000);
    }
    throw new Error("the key ceremony did not finish");
  };
  const wallets = async () => {
    await Promise.all([register(sdk, alice, 0), register(sdk, bob, 0)]);
    await deposit(sdk, alice, AMOUNT * 2n);
    await merge(sdk, alice);
  };
  await Promise.all([ceremony(), wallets()]);
  if (!(await chain.groupKey())?.inRegistry) throw new Error("the group key is not in the registry");
  const sent = await transfer(sdk, alice, engine(sdk, alice, stack.tokenLedger, tmp), bob, AMOUNT);
  await waitForTx(sent.hash);
  say(`  key ceremony done; transfer of ${xlm(AMOUNT)} XLM ${sent.hash}`);

  // ------------------------------------------------------------ the two parties
  const requester = new Party("requester", join(tmp, "requester"), "packages/cli/src/authority.ts", instancePath);
  const court = new Party("court", join(tmp, "court"), "packages/cli/src/cosign.ts", instancePath);
  const courtKey = /G[A-Z2-7]{55}/.exec(await court.ok(["init"]))![0];
  for (let attempt = 1; ; attempt += 1) {
    const r = await requester.run(["init", "--label", "Example requester and court, testnet fiction"]);
    if (r.code === 0) break;
    if (attempt === 6) throw new Error(`requester: init: ${r.text.trim()}`);
    await sleep(attempt * 10_000); // Friendbot limits how often it is asked
  }
  const joined = await requester.ok(["joint", "--cosigner", courtKey]);
  const account = /account (G[A-Z2-7]{55}): thresholds/.exec(joined)![1]!;
  const setupTx = /tx\/([0-9a-f]{64})/.exec(joined)![1]!;
  const authority = { ...(await readAccountSigners(account)), names: { [account]: "requester (the account's own key)", [courtKey]: "court" }, setupTx };

  const transactions: SeparateRun["transactions"] = [];
  /** The requester's command with --handoff, and the court's cosign for each of the `files` transactions it hands off. */
  const handOff = async (args: string[], files: number): Promise<string> => {
    const command = args[0]!;
    const out = join(requester.home, `${command}.json`);
    let ended: { code: number | null; text: string } | undefined;
    const first = requester.run([...args, "--handoff", out]).then((r) => (ended = r));
    for (let n = 1; n <= files; n += 1) {
      const from = handoffPath(out, n);
      let tx: Transaction | undefined;
      while (!tx) {
        if (ended) throw new Error(`requester: ${command} ended with ${ended.code} before file ${n}: ${ended.text.trim()}`);
        if (existsSync(from)) {
          try {
            tx = parseCosignFile(readFileSync(from, "utf8"));
          } catch {
            // still being written
          }
        }
        if (!tx) await sleep(300);
      }
      const inbox = join(court.home, `received-${command}-${n}.json`);
      writeFileSync(inbox, readFileSync(from));
      await court.ok([inbox, "--yes"]);
      const t = await waitForTx(tx.hash().toString("hex"));
      const { method } = describeCall(tx);
      transactions.push({ what: `${method}: signed by the requester's process, then by the court's`, method, command, hash: t.hash, ledger: t.ledger, envelope: t.envelope.toXDR("base64") });
      say(`  ${method}: ${t.hash}`);
    }
    const r = await first;
    if (r.code !== 0) throw new Error(`requester: ${command} ended with ${r.code}: ${r.text.trim()}`);
    return r.text;
  };

  await handOff(["register", "--handoff-for", "10m"], 1);
  const legal = join(requester.home, "order.txt");
  writeFileSync(legal, "Example Court, testnet fiction: order demo-joint/2\n");
  const opened = await handOff(["open", "--tx", sent.hash, "--legal-file", legal, "--notice", "7m", "--expires", "6m", "--handoff-for", "3m", "--record"], 1);
  const id = Number(/warrant (\d+) opened/.exec(opened)![1]);
  let ctxs = await guardians();
  const quiet = () => undefined;
  await approveAndDeliver(ctxs[0]!, id, { waitSeconds: 0, emit: quiet, recordFromReading: true });
  await approveAndDeliver(ctxs[1]!, id, { waitSeconds: 0, emit: quiet, recordFromReading: true });
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: quiet });
  const { delivered } = (await chain.warrant(id))!;
  if (delivered.length !== 2) throw new Error("two guardians did not deliver");
  const checked = (await chain.blindedPoints(id)) !== null;
  say(`  guardians ${delivered.join(" and ")} delivered${checked ? ": the contract checked each of their 8 parts" : ""}`);

  const extension = join(requester.home, "extension.txt");
  writeFileSync(extension, "Example Court, testnet fiction: order demo-joint/3, later notice\n");
  await handOff(["extend", String(id), "--notice", "8m", "--order-file", extension, "--handoff-for", "3m", "--record"], 1);
  ctxs = await guardians();
  for (const c of ctxs.slice(0, 2)) await approveExtension(c, id, quiet, "from-reading");
  const noticeAt = (await chain.warrant(id))!.noticeAt;

  const result = await requester.ok(["result", String(id)]);
  const openedAmount = /amount (\d+) stroops/.exec(result)?.[1];
  if (openedAmount !== AMOUNT.toString()) throw new Error(`the requester opened ${openedAmount}, Alice sent ${AMOUNT}`);
  say(`  the requester's process opened ${xlm(openedAmount)} XLM; waiting for the notice date ${new Date(noticeAt * 1000).toISOString()}`);
  while ((await chain.now()) <= noticeAt) await sleep(5000);
  await handOff(["publish", String(id), "--record"], publishHandOffs(checked, delivered.length));

  if (requester.keyFiles().join() !== "authority.json" || court.keyFiles().join() !== "cosigner.json") throw new Error("a party's folder holds another key than its own");

  const separate: SeparateRun = {
    recordedAt: new Date().toISOString(),
    note: `npm run demo:joint -- --separate: a second instance. The requester ran npm run authority (register, open, extend, publish, each with --handoff) and the court ran npm run cosign, in separate processes with separate home folders, each holding only its own key; the once-signed file was copied from one folder to the other. Both ran on one computer. The warrant is ${checked ? "a checked one: its parts were verified by the contract when they were posted, so publishing it is one transaction" : "an ordinary one"}. The guardians were played by the script. No secret is recorded.`,
    contract: d.contractId,
    ...(committed.wasmSha256 === wasmSha256 ? {} : { wasmSha256 }),
    deployedLedger: d.tx.ledger,
    token: stack.token,
    authority,
    warrant: { id, openTx: transactions[1]!.hash, extensionTx: transactions[2]!.hash, newNoticeAt: noticeAt, openedAmount, sentAmount: AMOUNT.toString() },
    transactions,
  };
  const rec = { ...committed, separate };
  writeFileSync(jointRecordPath(), `${JSON.stringify(rec, null, 2)}\n`);
  const lines = [...jointRecordChecks(rec), ...(await jointLiveChecks(rec, liveJointReader)).lines].filter((l) => l.text.startsWith("separate processes") || l.verdict === "fail");
  for (const l of lines) say(checkLine(l));
  say("\nadded to reference/joint-testnet.json; npm run verify -- --joint checks it again");
  if (lines.some((l) => l.verdict === "fail")) throw new Error("a check of this run failed");
}

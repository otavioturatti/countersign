/**
 * npm run no-admin-run: an instance whose registry has no admin and no manager
 * but the quorum's contract, on the Stellar testnet, from an empty registry to
 * the public check (about 20 minutes; every guardian, operator, authority and
 * verify command is its own process).
 *
 *   The operator deploys a new registry and token, and the instance from three
 *   guardian cards (npm run operator -- deploy). The guardians choose it with
 *   WARRANT_INSTANCE and make the key with npm run guardian. The operator then
 *   gives up its manager role and the registry's admin, for good
 *   (npm run operator -- renounce), before any account registers with the
 *   token. Alice sends Bob two confidential transfers; the authority opens a
 *   checked warrant over them; guardians 1 and 2 approve and deliver; the
 *   authority opens the amounts and, at the notice date, publishes the trail.
 *   npm run verify must then have no warning.
 *
 * With no word it plays the three guardians too, with accounts of its own. For
 * three people on their computers, the same steps one by one, in one folder
 * (--dir, which keeps the operator's, the authority's and the wallets' keys)
 * and on one instance file (--instance), run again after a failure to go on:
 *
 *   setup --cards <file> --cards <file> --cards <file>   registry, token, instance
 *   (the three guardians: npm run guardian, within an hour of each other)
 *   renounce     the operator gives up the registry
 *   open         two transfers and the warrant over them; --notice says when it is published (default 24h)
 *                (again after a warrant that expired or was refused: a new one over the same transfers)
 *   (two guardians: npm run guardian -- approve <the number it says>)
 *   finish       the amounts, the trail at the notice date, verify, and the record
 *
 * With WARRANT_WRITE_EVIDENCE=1 it writes the record: the instance file (without
 * --instance, reference/no-admin.json), its -snapshot.json, and
 * contracts/warrant/evidence/testnet-<name>-<date>.json and .log. Otherwise
 * everything stays in the run's folder (WARRANT_RUN_DIR or --dir).
 */

import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

import { Asset, Keypair, Operation, StrKey, TransactionBuilder, nativeToScVal, scValToNative, xdr, type Transaction } from "@stellar/stellar-sdk";
import { RpcTransferLookup, TESTNET, WarrantClient, addrVal, bytesVal, errorMessage, fundWithFriendbot, invokeContract, ledgerTime, loadInstance, parseInstance, rawRpc, registryKey, rpcServer, submitClassic, u32Val, waitForTx, type DeployedInstance } from "@warrant/chain";
import { toHex } from "@warrant/core";

import { loadAuthority, openResult } from "../../../cli/src/authority-core.js";
import { collect } from "../../../tools/src/collect.js";
import { closeProvers, deposit, engine, merge, register, sdkClient, transfer, wallet } from "../../../tools/src/demo/wallets.js";
import { currentVerifier, deployContract, ensureWasm, entryLives, extendTtl, instanceKey, wasmBytes } from "../../../tools/src/infra.js";
import { LiveReader, infoOf } from "../../../tools/src/live.js";
import { readAccessOf } from "../../../tools/src/registry-access.js";
import { toJsonText } from "../../../tools/src/snapshot.js";
import { commandLine } from "../../../tools/src/usage.js";
import { ROOT, Run, type ProcRun, type TxSeen } from "./pop-stack.js";

const STEPS = ["setup", "renounce", "open", "finish"] as const;
type Step = (typeof STEPS)[number];
const VALUES = ["--cards", "--dir", "--instance", "--notice"];

// Before anything else: --help and a mistyped option must not start the run.
commandLine(import.meta.url, "no-admin-run", { values: VALUES, words: 1 });

const AUTHORITY = "Example Court (testnet fiction)";
const LEGAL = "Example Court (testnet fiction), order 0301/2026: disclose the amounts of the two transfers named in the sealed scope. Test only, not a real order.";
const XLM = 10_000_000n;
const AMOUNTS = [180_000_000n, 64_000_000n] as const;
const AUDITOR = 0;
/** About 90 days of ledgers, as the other recorded instances were given. */
const KEEP = 1_555_200;

function commandWords(argv: string[]): { step: Step | null; cards: string[]; dir?: string; instance?: string; notice?: string } {
  const got: Record<string, string[]> = {};
  const words: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const [name, inline] = argv[i]!.split(/=(.*)/s) as [string, string | undefined];
    if (VALUES.includes(name)) (got[name] ??= []).push(inline ?? argv[(i += 1)]!);
    else words.push(argv[i]!);
  }
  const step = (words[0] ?? null) as Step | null;
  const last = (n: string) => got[n]?.at(-1);
  const bad = (why: string): never => {
    process.stderr.write(`error: ${why} (npm run no-admin-run -- --help)\n`);
    process.exit(2);
  };
  if (step !== null && !STEPS.includes(step)) bad(`unknown step ${step}`);
  if (step !== null && (!last("--dir") || !last("--instance"))) bad(`${step} needs --dir <folder> and --instance <file>`);
  const cards = (got["--cards"] ?? []).map((f) => resolve(f));
  if (step === "setup" ? cards.length !== 3 : cards.length > 0) bad("setup, and only setup, takes --cards three times");
  const notice = last("--notice");
  if (notice !== undefined && (!/^\d+[mh]$/.test(notice) || (step !== null && step !== "open"))) bad("--notice is for open: a number of minutes or hours, such as 24h");
  return { step, cards, ...(last("--dir") ? { dir: resolve(last("--dir")!) } : {}), ...(last("--instance") ? { instance: resolve(last("--instance")!) } : {}), ...(notice ? { notice } : {}) };
}

const cmd = commandWords(process.argv.slice(2));
const dir = cmd.dir ?? process.env.WARRANT_RUN_DIR;
const run = new Run("no-admin", { ...(dir ? { dir } : {}), ...(cmd.instance ? { instance: cmd.instance } : {}) });
const env = { WARRANT_KEYSTORE: "off" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const guardian = (i: number, args: string[]) => run.run("guardian", `g${i}`, args, env);
const operator = (args: string[]) => run.run("operator", "operator", args, env);
const authority = (args: string[]) => run.run("authority", "authority", args, env);
const contractOf = () => loadInstance(run.instance) as DeployedInstance;

// ---------------------------------------------------------------- what a later step needs, and what was done

interface State {
  started: number;
  done: Record<string, unknown>;
  txs: TxSeen[];
  procs: ProcRun[];
  log: string[];
}
const statePath = join(run.dir, "state.json");
const state: State = existsSync(statePath) ? (JSON.parse(readFileSync(statePath, "utf8")) as State) : { started: Date.now(), done: {}, txs: [], procs: [], log: [] };
run.txs.push(...state.txs);
run.procs.push(...state.procs);
run.logLines.push(...state.log);
const alone = cmd.step === null || state.done.rehearsal === true;
if (cmd.step === null) state.done.rehearsal = true;
const save = () => writeFileSync(statePath, `${JSON.stringify({ ...state, txs: run.txs, procs: run.procs, log: run.logLines }, null, 1)}\n`, { mode: 0o600 });

/** Does a thing one time, whatever the number of runs of its step. */
async function once<T>(name: string, f: () => Promise<T>): Promise<T> {
  if (!(name in state.done)) {
    try {
      state.done[name] = (await f()) ?? null;
    } finally {
      save();
    }
  }
  return state.done[name] as T;
}

// ---------------------------------------------------------------- the steps

async function setup(cards: string[]): Promise<void> {
  if (!("instance" in state.done) && existsSync(run.instance)) throw new Error(`${run.instance} exists already: name a new file`);
  await once("operator", () => operator(["init"]));
  const kp = run.operatorKey();
  const me = kp.publicKey();
  const verifier = currentVerifier(run.dir);
  await once("code", async () => {
    for (const role of ["registry", "token", "warrant"] as const) {
      const w = await ensureWasm(kp, role);
      if (w.tx) run.tx("operator", `${role} wasm ${w.action}`, w.tx);
    }
  });
  const registry = await once("registry", async () => {
    const d = await deployContract(kp, wasmBytes("registry").sha256, [addrVal(me), addrVal(me)], "deploy auditor registry");
    run.tx("operator", `auditor registry deployed: ${d.contractId} (admin and manager: the operator)`, d.tx);
    return d.contractId;
  });
  const compliance = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("policy"), val: xdr.ScVal.scvVoid() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("sac_passthrough"), val: nativeToScVal(false) }),
  ]);
  const token = await once("token", async () => {
    const d = await deployContract(kp, wasmBytes("token").sha256, [addrVal(me), addrVal(Asset.native().contractId(TESTNET.passphrase)), addrVal(verifier), addrVal(registry), compliance], "deploy confidential token");
    run.tx("operator", `confidential token deployed: ${d.contractId}`, d.tx);
    return { id: d.contractId, ledger: d.ledger, verifier };
  });
  await once("instance", () => operator(["deploy", ...cards.flatMap((c) => ["--cards", c]), "--registry", registry, "--auditor-id", String(AUDITOR), "--token", token.id, "--out", run.instance, "--yes"]));
  // Nobody ever put another key on this auditor id: the guardians' is the only one it will have.
  assert.equal(await registryKey(registry, AUDITOR), null);
  run.log(`the instance ${contractOf().contract} waits for its three guardians: WARRANT_INSTANCE=${basename(run.instance)}, npm run guardian`);
}

async function renounce(): Promise<void> {
  const inst = contractOf();
  const chain = new WarrantClient(inst.contract, inst.deployedLedger);
  const gk = await chain.groupKey();
  if (!gk) throw new Error("the guardians have not made the key yet: the three of them run npm run guardian first");
  if (!gk.inRegistry) await operator(["finalize-key"]);
  if (!("renounced" in state.done)) {
    // No code: an earlier run of this step stopped right after the second transaction.
    const code = /--confirm ([0-9a-f]{8})/.exec(await operator(["renounce"]))?.[1];
    if (code) await operator(["renounce", "--confirm", code]);
    await once("renounced", async () => ({ at: new Date().toISOString() }));
  }
  const access = await once("access", () => readAccessOf(inst.contract));
  assert.deepEqual([access.admin, access.managers, access.roleAdmin, access.granters], [null, [inst.contract], null, []], "the contract is the only one left");
  // What the operator could do an hour ago, asked again: the registry refuses it before anything is sent.
  await once("refused", async () => {
    const kp = run.operatorKey();
    const me = kp.publicKey();
    const out: { call: string; error: string }[] = [];
    const calls: [string, xdr.ScVal[]][] = [
      ["rotate_key", [u32Val(AUDITOR), bytesVal(new Uint8Array(gk.key)), addrVal(me)]],
      ["register_key", [u32Val(1), bytesVal(new Uint8Array(gk.key)), addrVal(me)]],
      ["grant_role", [addrVal(me), xdr.ScVal.scvSymbol("manager"), addrVal(me)]],
      ["revoke_role", [addrVal(inst.contract), xdr.ScVal.scvSymbol("manager"), addrVal(me)]],
    ];
    for (const [call, args] of calls) {
      const err = await invokeContract(kp, inst.registry, call, args).then(() => null, errorMessage);
      if (err === null) throw new Error(`the registry took ${call} from the operator`);
      const error = /Error\(\w+, [#\w]+\)/.exec(err)?.[0] ?? err.split("\n")[0]!;
      run.log(`the operator tries ${call}: refused in simulation, ${error}`);
      out.push({ call, error });
    }
    return out;
  });
}

async function open(notice: string): Promise<void> {
  if (!("renounced" in state.done)) throw new Error("run the renounce step first: no account registers with the token before it");
  const inst = contractOf();
  const token = state.done.token as { id: string; ledger: number; verifier: string };
  await once("authority", async () => {
    await authority(["init", "--label", AUTHORITY]);
    await authority(["register", "--record"]);
  });
  const secrets = await once("wallets", async () => {
    const [a, b] = [Keypair.random(), Keypair.random()];
    await submitClassic(run.operatorKey(), [a, b].map((k) => Operation.createAccount({ destination: k.publicKey(), startingBalance: "300" })), "create accounts");
    return { alice: a.secret(), bob: b.secret() };
  });
  const client = sdkClient({ token: token.id, verifier: token.verifier, registry: inst.registry });
  const w = { alice: wallet("alice", Keypair.fromSecret(secrets.alice), token.id), bob: wallet("bob", Keypair.fromSecret(secrets.bob), token.id) };
  for (const x of Object.values(w)) {
    await once(`${x.name} registered`, async () => run.tx(x.name, `registered under auditor id ${AUDITOR}`, (await register(client, x, AUDITOR)).hash));
    await once(`${x.name} deposit`, async () => run.tx(x.name, "deposit", await deposit(client, x, 100n * XLM)));
    await once(`${x.name} merge`, async () => run.tx(x.name, "merge", await merge(client, x)));
  }
  const e = engine(client, w.alice, token.ledger, run.dir);
  const sent: string[] = [];
  for (const [i, amount] of AMOUNTS.entries()) {
    sent.push(
      await once(`transfer ${i + 1}`, async () => {
        const r = await transfer(client, w.alice, e, w.bob, amount);
        await waitForTx(r.hash);
        run.tx("alice", `confidential transfer ${i + 1} to bob`, r.hash);
        return r.hash;
      }),
    );
  }
  await closeProvers();
  const chain = new WarrantClient(inst.contract, inst.deployedLedger);
  const before = await chain.warrantCount();
  if ("opened" in state.done && ["Expired", "Rejected"].includes((await chain.status(before)).state)) {
    run.log(`warrant ${before} ended without two approvals: opening another`);
    delete state.done.opened;
  }
  await once("opened", async () => {
    const legal = join(run.dir, "order.txt");
    writeFileSync(legal, LEGAL);
    const seconds = Number(notice.slice(0, -1)) * (notice.endsWith("h") ? 3600 : 60);
    const said = await authority(["open", ...sent.flatMap((t) => ["--tx", t]), "--legal-file", legal, "--notice", `${seconds}s`, "--expires", `${seconds - Math.min(600, Math.round(seconds / 12))}s`, "--record"]);
    assert.match(said, /checked warrant: the contract verifies each guardian's part/);
  });
  const id = await chain.warrantCount();
  const rec = (await chain.warrant(id))!;
  run.log(`warrant ${id} is open: two guardians approve it before ${new Date(rec.expiresAt * 1000).toISOString()}; the notice date is ${new Date(rec.noticeAt * 1000).toISOString()}`);
}

async function finish(): Promise<void> {
  const inst = contractOf();
  const chain = new WarrantClient(inst.contract, inst.deployedLedger);
  const id = await chain.warrantCount();
  if (id === 0) throw new Error("run the open step first");
  const status = await chain.status(id);
  if (status.delivered.length < 2) throw new Error(`warrant ${id} has ${status.delivered.length} of 2 deliveries: two guardians run npm run guardian -- approve ${id} first`);
  const amounts = await once("amounts", async () => {
    assert.equal(((await authority(["result", String(id)])).match(/^OPENED transfer/gm) ?? []).length, 2);
    const r = await openResult(chain, loadAuthority(run.home("authority"))!, new RpcTransferLookup(inst.token), id);
    assert.ok(r.events.every((x) => x.cTransferOk && x.channelsAgree));
    assert.deepEqual(r.events.map((x) => x.amount), [...AMOUNTS], "the amounts Alice sent");
    return r.events.map((x) => x.amount.toString());
  });
  const { noticeAt } = (await chain.warrant(id))!;
  for (let now = await ledgerTime(); now < noticeAt + 1; now = await ledgerTime()) {
    run.log(`waiting ${noticeAt + 1 - now} s for the notice date`);
    await sleep(Math.min(60, noticeAt + 2 - now) * 1000);
  }
  await once("published", () => authority(["publish", String(id), "--record"]));
  // That command prints its transaction on a line of its own.
  for (const t of run.txs) if (t.what === "") t.what = `the scope of warrant ${id} revealed at the notice date`;

  // Every contract entry the run touched, kept for about 90 days.
  const ttl = await once("ttl", async () => {
    const mine = new Set([inst.contract, inst.registry, inst.token]);
    const keys = new Map([...mine].map((c) => [instanceKey(c).toXDR("base64"), instanceKey(c)] as const));
    for (const t of run.txs) {
      const r = await rpcServer().getTransaction(t.hash);
      if (r.status !== "SUCCESS") throw new Error(`${t.what}: transaction ${t.hash} is ${r.status}`);
      const tx = r.envelopeXdr.switch().name === "envelopeTypeTxFeeBump" ? r.envelopeXdr.feeBump().tx().innerTx().v1().tx() : r.envelopeXdr.v1().tx();
      if (tx.ext().switch() !== 1) continue;
      const f = tx.ext().sorobanData().resources().footprint();
      for (const k of [...f.readOnly(), ...f.readWrite()]) {
        if (k.switch().name !== "contractData" || k.contractData().durability().name !== "persistent") continue;
        const c = k.contractData().contract();
        if (c.switch().name === "scAddressTypeContract" && mine.has(StrKey.encodeContract(c.contractId() as unknown as Buffer))) keys.set(k.toXDR("base64"), k);
      }
    }
    const all = [...keys.values()];
    const { latest, lives } = await entryLives(all.slice(0, 200));
    const live = all.filter((_, i) => lives[i]?.live && lives[i]!.left! < KEEP);
    const hashes: string[] = [];
    for (let i = 0; i < live.length; i += 30) {
      const t = await extendTtl(run.operatorKey(), live.slice(i, i + 30), KEEP);
      run.tx("operator", `extend_footprint_ttl of ${live.slice(i, i + 30).length} entries to ${KEEP} ledgers, about 90 days`, t.hash);
      hashes.push(t.hash);
    }
    return { entries: live.length, extendTo: KEEP, untilLedger: latest + KEEP, transactions: hashes };
  });

  await sleep(10_000);
  const live = await run.run("verify", "anyone", ["--instance", run.instance], env);
  const info = infoOf(parseInstance(JSON.parse(readFileSync(run.instance, "utf8")), run.instance) as DeployedInstance);
  const snapshot = join(run.dir, "snapshot.json");
  writeFileSync(snapshot, toJsonText(await collect(new LiveReader(info), info)));
  const offline = await run.run("verify", "anyone", ["--snapshot", snapshot], env);
  const pick = (text: string, re: RegExp) => text.split("\n").filter((l) => re.test(l)).map((l) => l.trim().split(run.dir).join("<run>"));

  // The registry's whole life: each call to it, signed envelope included.
  const registryCalls: { what: string; hash: string; ledger: number; at: string; source: string; call: string; args: string[]; envelope: string; resultXdr: string }[] = [];
  for (const t of run.txs) {
    const r = (await rawRpc("getTransaction", { hash: t.hash })) as { status: string; ledger: number; createdAt: string; envelopeXdr: string; resultXdr: string };
    const tx = TransactionBuilder.fromXDR(r.envelopeXdr, TESTNET.passphrase) as Transaction;
    const op = (tx.operations ?? [])[0];
    if (op?.type !== "invokeHostFunction") continue;
    const call = op.func.switch().name === "hostFunctionTypeInvokeContract" ? op.func.invokeContract() : null;
    const to = call && StrKey.encodeContract(call.contractAddress().contractId() as unknown as Buffer);
    if (!(to === inst.registry || t.what.startsWith(`auditor registry deployed: ${inst.registry}`))) continue;
    registryCalls.push({ what: t.what, hash: t.hash, ledger: r.ledger, at: new Date(Number(r.createdAt) * 1000).toISOString(), source: tx.source, call: call ? call.functionName().toString() : "deploy", args: call ? call.args().map((a) => String(scValToNative(a))) : [], envelope: r.envelopeXdr, resultXdr: r.resultXdr });
  }
  const started = new Date(state.started);
  const name = basename(run.instance, ".json") === "instance" ? "no-admin" : basename(run.instance, ".json");
  const record = {
    run: alone ? "npm run no-admin-run" : "npm run no-admin-run, step by step: setup, renounce, open, finish",
    date: started.toISOString().slice(0, 10),
    started: started.toISOString(),
    seconds: Math.round((Date.now() - state.started) / 1000),
    network: "testnet",
    note: alone ? "Fresh accounts, registry, token and instance. One script started every command, the three guardians' included, on one computer: three processes, not three people." : "The guardians ran their commands on their own computers; this script ran the operator's, the authority's and the wallets'.",
    contract: inst.contract,
    registry: inst.registry,
    token: inst.token,
    auditorId: inst.auditorId,
    wasmSha256: inst.file.wasmSha256,
    operator: run.operatorKey().publicKey(),
    guardians: inst.guardians.map((g) => g.address),
    registryCalls,
    registryAfter: state.done.access,
    operatorRefusedInSimulation: state.done.refused,
    amountsOpened: amounts,
    ttl,
    verify: pick(live, /registry's key|WARN|facts checked/),
    verifyOffline: pick(offline, /WARN|facts checked/),
    transactions: await run.facts(),
    processes: run.procs,
  };
  const write = process.env.WARRANT_WRITE_EVIDENCE === "1";
  run.writeEvidence(`testnet-${name}-${["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"][started.getUTCMonth()]}${record.date.slice(8)}`, record, write);
  if (write) {
    mkdirSync(join(ROOT, "reference"), { recursive: true });
    const to = cmd.instance ?? join(ROOT, "reference", `${name}.json`);
    if (to !== run.instance) copyFileSync(run.instance, to);
    copyFileSync(snapshot, to.replace(/\.json$/, "-snapshot.json"));
  }
  run.log(`done in ${record.seconds} s; instance ${inst.contract}, registry ${inst.registry}`);
  assert.deepEqual(pick(live, /WARN/), [], "verify has a warning");
}

// ---------------------------------------------------------------- one step, or the rehearsal of all of them

/** The three guardians as three people would run them: the plain command, not all at the same moment. */
async function rehearsal(): Promise<void> {
  await Promise.all([1, 2, 3].map((i) => guardian(i, ["init", "--label", `rehearsal guardian ${i}`])));
  await setup([1, 2, 3].map((i) => join(run.home(`g${i}`), "card.txt")));
  await Promise.all(
    [1, 2, 3].map(async (i) => {
      await sleep((i - 1) * 45_000);
      const said = await guardian(i, []);
      assert.match(said, /group key created/);
    }),
  );
  await renounce();
  await open(cmd.notice ?? "12m");
  await Promise.all(
    [1, 2].map(async (i) => {
      await sleep((i - 1) * 45_000);
      // With no terminal the command shows the review and asks for its code instead of the question.
      const shown = await run.start("guardian", `g${i}`, ["approve", "1"], { env }).done;
      const code = /approve 1 --confirm ([0-9a-f]{8})/.exec(shown.text)?.[1];
      assert.ok(code, shown.text);
      assert.match(await guardian(i, ["approve", "1", "--confirm", code]), /delivery recorded/);
    }),
  );
  await finish();
}

try {
  if (cmd.step === "setup") await setup(cmd.cards);
  else if (cmd.step === "renounce") await renounce();
  else if (cmd.step === "open") await open(cmd.notice ?? "24h");
  else if (cmd.step === "finish") await finish();
  else await rehearsal();
} catch (err) {
  run.log(`stopped: ${errorMessage(err)}`);
  process.exitCode = 1;
} finally {
  save();
}

/**
 * One guardian of the three-machines run. It makes its own account and share
 * in a fresh folder of this computer, announces its public address on the
 * board, and then runs the commands of the guardian guide, npm run guardian
 * -- init, next, review and approve, each as its own process. What it adds is
 * only the waiting, the checks of what it reads from the testnet, and the yes
 * a person would give after reading the review.
 */

import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { WarrantClient, explorerAccount, explorerContract, explorerTx, parseCard, parseInstance, saveInstance, type DeployedInstance, type InstanceFile } from "@warrant/chain";
import { toHex } from "@warrant/core";

import { loadIdentity } from "../../../guardian/src/identity.js";
import { openKeystore } from "../../../guardian/src/keystore/session.js";
import { systemBackends } from "../../../guardian/src/keystore/vault.js";
import { allArrived, arrivalMs } from "./arrivals.js";
import { COORDINATOR_SLOT, DONE, GUARDIANS, READY, announce, failedStatus, guardianSlot, readBlob, readData, readSlot, readStatus, statusEntry } from "./board.js";
import { confirmCode, guardianCommand, hashesIn } from "./command.js";
import { fund, header, type Machine } from "./machine.js";
import { Stop, again, until } from "./wait.js";

const MIN = 60_000;
/** The two guardians that approve; the other one stays silent, since two of three are enough. */
export const APPROVERS: readonly number[] = [2, 3];

/** What the coordinator announces once the warrant is open. */
export interface WarrantNote {
  id: number;
  authority: string;
  file: InstanceFile;
}

/** Why an announced instance is not one this guardian can take part in, or null. `slots`: the addresses it read on the board. */
export function setupProblem(inst: Pick<DeployedInstance, "guardians">, me: { index: number; address: string; x25519: string }, slots: ReadonlyMap<number, string>): string | null {
  const mine = inst.guardians[me.index - 1];
  if (mine?.address !== me.address || mine.x25519 !== me.x25519) return `the announced contract does not have this machine as guardian ${me.index}: somebody else wrote to the board, or the coordinator read something else`;
  if (new Set(inst.guardians.map((g) => g.address)).size !== 3) return "the announced contract has the same guardian twice";
  for (const [i, address] of slots) if (inst.guardians[i - 1]!.address !== address) return `the announced contract does not have ${address}, which the board names, as guardian ${i}`;
  return null;
}

/** Why the second announcement does not go with the first, or null: only the sealed order and the authority's name may be new. */
export function noteProblem(setup: InstanceFile, note: WarrantNote): string | null {
  const same = (["contract", "registry", "token", "auditorId", "deployedLedger", "guardians"] as const).every((k) => JSON.stringify(setup[k]) === JSON.stringify(note.file?.[k]));
  if (!same) return "the coordinator announced another instance together with the warrant";
  if (!Number.isSafeInteger(note.id) || note.id < 1) return "the coordinator announced no warrant id";
  return null;
}

export async function guardianRole(m: Machine, index: number): Promise<void> {
  const { say } = m;
  const slot = guardianSlot(index);
  header(m, `guardian ${index} of 3`);
  const home = join(m.dir, "warrant");
  const instance = join(m.dir, "instance.json");
  // The system's own keystore, named, so that a missing one stops the run instead of leaving a share in clear text.
  const keystore = process.env.WARRANT_KEYSTORE ?? systemBackends(process.platform)[0]!;
  const env = { ...process.env, WARRANT_HOME: home, WARRANT_INSTANCE: instance, WARRANT_KEYSTORE: keystore, WARRANT_LANG: "en", WARRANT_POLL_SECONDS: "3", NO_COLOR: "1" };
  const hashes = new Set<string>();
  const run = async (...args: string[]) => {
    const r = await guardianCommand(args, env, say);
    for (const h of r.lines.flatMap(hashesIn)) hashes.add(h);
    return r;
  };

  say("1. this machine's own account and keys");
  const label = `runner ${index}`;
  await again("guardian init", async () => {
    const r = await run("init", "--label", label);
    if (r.code !== 0 && r.code !== 2) throw new Error(`exit code ${r.code}`);
  }, say, 3);
  const card = parseCard(readFileSync(join(home, "card.txt"), "utf8"));
  await fund(m, card.address);
  say(`ADDRESS guardian ${index} (${m.os}): ${card.address}`);
  say(`  ${explorerAccount(card.address)}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `guardian_${index}=${card.address}\n`);

  // Only the announcements are signed here; the ceremony and the warrant are signed by the guardian command.
  Object.assign(process.env, { WARRANT_KEYSTORE: keystore });
  await openKeystore(home, "en", "status");
  const identity = loadIdentity(home);
  if (!identity) throw new Stop("the guardian command left no identity");
  const signer = identity.keypair;
  m.onFailure = async (why) => void (await announce(signer, [failedStatus(why)]));

  say("2. the board");
  const own = [
    { name: "run", value: m.board.rawPublicKey() },
    { name: "role", value: Buffer.from(slot) },
    { name: "os", value: Buffer.from(m.os) },
    { name: "x25519", value: card.x25519 },
    statusEntry(READY),
  ];
  await fund(m, m.board.publicKey());
  const tx = await announce(signer, own, { keypair: m.board, slot });
  hashes.add(tx.hash);
  say(`ready: this machine wrote its address into ${slot} of the board\n  ${explorerTx(tx.hash)}`);

  let coordinator: string | null = null;
  const others = async (): Promise<void> => {
    const s = coordinator ? await readStatus(readData, coordinator) : null;
    if (s?.startsWith("failed")) throw new Stop(`the coordinator stopped (${s})`);
  };
  const board = m.board.publicKey();
  const check = async (): Promise<void> => {
    const mine = await readSlot(readData, board, slot);
    if (mine.kind !== "ok" || mine.address !== card.address) throw new Stop(`somebody else wrote to ${slot} of the board`);
    await others();
  };
  await allArrived(["the coordinator", ...GUARDIANS.filter((i) => i !== index).map((i) => `guardian ${i}`)], async (role) => {
    const s = await readSlot(readData, board, role === "the coordinator" ? COORDINATOR_SLOT : guardianSlot(Number(role.slice(-1))));
    if (s.kind !== "ok") return null;
    // The first valid coordinator is kept for the whole run: from here on only its own account is read.
    if (role === "the coordinator") coordinator = s.address;
    say(`${role} is here: ${s.address}`);
    return s.address;
  }, { timeoutMs: arrivalMs(), startedAt: m.startedAt, check, say });
  const setup = await until("the coordinator's contract", async () => {
    await check();
    return (await readBlob(readData, coordinator!, "setup")) as InstanceFile | null;
  }, { timeoutMs: 10 * MIN, say });
  const inst = parseInstance(setup, "the coordinator's announcement");
  if (!inst.deployed) throw new Stop("the coordinator announced no contract");
  const slots = new Map<number, string>();
  for (const i of GUARDIANS) {
    const s = await readSlot(readData, board, guardianSlot(i));
    if (s.kind === "ok") slots.set(i, s.address);
  }
  const problem = setupProblem(inst, { index, address: card.address, x25519: `x25519:${toHex(card.x25519)}` }, slots);
  if (problem) throw new Stop(problem);
  saveInstance(instance, setup);
  const chain = new WarrantClient(inst.contract, inst.deployedLedger);
  say(`CONTRACT ${inst.contract}\n  ${explorerContract(inst.contract)}`);

  say("3. the key ceremony and the proof of possession, with the other two machines");
  let failures = 0;
  await until("the group key", async () => {
    await others();
    // Short runs, each going on where the last one stopped, so that another machine's failure is noticed.
    const r = await run("next", "--wait", "2m");
    failures = r.code === 0 ? 0 : failures + 1;
    if (failures >= 6) throw new Stop(`npm run guardian -- next failed ${failures} times in a row (exit code ${r.code}, its last lines are above)`);
    const gk = await chain.groupKey();
    return gk?.inRegistry && (await chain.popProof(gk.epoch)) ? true : null;
  }, { timeoutMs: 10 * MIN, say });
  say("the key is in the registry; this machine holds one share of it, which never left it");

  if (APPROVERS.includes(index)) {
    say("4. the warrant");
    const note = await until("the warrant", async () => {
      await others();
      return (await readBlob(readData, coordinator!, "warrant")) as WarrantNote | null;
    }, { timeoutMs: 10 * MIN, say });
    const wrong = noteProblem(setup, note);
    if (wrong) throw new Stop(wrong);
    const w = await again("reading the warrant", async () => {
      const x = await chain.warrant(note.id);
      if (!x) throw new Error(`the RPC does not show warrant ${note.id} yet`);
      return x;
    }, say);
    if (w.authority !== note.authority) throw new Stop(`warrant ${note.id} was opened by ${w.authority}, not by the authority the coordinator announced`);
    saveInstance(instance, note.file);
    say("a guardian's screen is private until the notice date; this one is public because the order is fiction and the run is a demonstration");
    // approve without a terminal acts only with the code its own review showed on this machine.
    const delivered = async () => (await chain.warrant(note.id))?.delivered.includes(index) === true;
    await again("approving the warrant", async () => {
      if (await delivered()) return;
      const rv = await run("review", String(note.id));
      if (rv.code === 2) throw new Stop("the guardian's own checks of the warrant failed: not approved");
      const code = rv.lines.map((l) => confirmCode(l, note.id)).find((c) => c);
      const r = code ? await run("approve", String(note.id), "--wait", "2m", "--confirm", code) : await run("next", "--wait", "1m");
      if (r.code !== 0) throw new Error(`exit code ${r.code}`);
    }, say, 4, 3000);
    await until("the other approval and this machine's delivery", async () => {
      if (await delivered()) return true;
      if ((await chain.now()) > w.expiresAt) throw new Stop(`warrant ${note.id} expired before this machine could deliver`);
      await others();
      await run("next", "--wait", "1m");
      return (await delivered()) ? true : null;
    }, { timeoutMs: 10 * MIN, say });
    say("approved and delivered: the contract checked each part when this machine posted it; only the authority can open the amount");
  } else say(`4. guardians ${APPROVERS.join(" and ")} answer the warrant; this machine does not, because two of three are enough`);

  const last = await again("the last announcement", () => announce(signer, [statusEntry(DONE)]), say);
  hashes.add(last.hash);
  say("");
  say(`TRANSACTIONS printed by guardian ${index}, ${card.address}, on ${m.os} (the ones it sent, and the one that set the key):`);
  for (const h of hashes) say(`  ${explorerTx(h)}`);
}


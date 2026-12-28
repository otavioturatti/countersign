/**
 * npm run operator -- grant [--instance <file>]
 * npm run operator -- renounce [--confirm <code>] [--instance <file>]
 *
 * With OpenZeppelin's v0.8.0 registry the operator that deployed it stays its
 * admin and one of its managers, and can put another key on the instance's
 * auditor id without the quorum (docs/THREAT_MODEL.md, "Registry admin").
 * `grant` makes the instance's contract a manager. `renounce` then gives up
 * the operator's manager role and the registry's admin, in that order: from
 * then on only the contract can write the key, which it does with the key its
 * guardians made, and nobody can change that back (docs/KEY_LIFECYCLE.md).
 *
 * `renounce` refuses to run unless
 *   - the contract already holds the manager role and runs a pinned build;
 *   - the registry's key is the guardians' key, so nothing is left that needs
 *     the operator;
 *   - what remains afterwards is the contract alone: no other account or
 *     contract that could write the key.
 * Alone it only shows what it would do, with a code of what it read; with
 * --confirm <code> it reads again and acts only when the code is the same.
 * Neither command has a default instance: --instance or WARRANT_INSTANCE names
 * the file. The others fall back on reference/testnet.json, which must not be
 * renounced because someone forgot a variable.
 * After each transaction it reads the registry until it shows it, and at the
 * end judges it as `npm run verify` does.
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { errorMessage, loadInstance, type DeployedInstance } from "@warrant/chain";

import { REGISTRY_BUILDS, readRegistryAccess, registryAccessLines, type RegistryAccess, type RegistryPort } from "../../tools/src/registry-access.js";
import { one, type Parsed } from "./args.js";

/** What the two commands read and send; a fake one in tests. The keys are hex; each send returns its transaction's hash. */
export interface RenouncePort extends RegistryPort {
  /** The guardians' key, by the contract; null before the ceremony ends. */
  groupKey(contract: string): Promise<string | null>;
  registryKey(registry: string, auditorId: number): Promise<string | null>;
  grantManager(contract: string, registry: string): Promise<string>;
  renounceManager(registry: string): Promise<string>;
  renounceAdmin(registry: string): Promise<string>;
  pause(): Promise<void>;
}

export interface Target {
  contract: string;
  wasm: string | null;
  access: RegistryAccess;
  groupKey: string | null;
  registryKey: string | null;
}

export interface RenouncePlan extends Target {
  operator: string;
  steps: ("manager" | "admin")[];
  code: string;
}

/** Where the instance came from, for the summary and for the commands it tells the operator to run. */
export interface Where {
  file: string;
  /** It is the instance of reference/testnet.json, whatever file names it. */
  reference: boolean;
  /** The instance of reference/testnet.json: other contracts share its registry, and renouncing through one of them renounces that registry. */
  of: { contract: string; registry: string; auditorId: number } | null;
  /** The option to repeat (" --instance <file>"), or "" when WARRANT_INSTANCE named the file. */
  option: string;
}

/** The instance these two commands act on: named by the operator, never a default. */
export function namedInstance(p: Parsed, env: Record<string, string | undefined>, root: string): { inst: DeployedInstance; where: Where } {
  const given = one(p, "instance");
  const file = given ?? env.WARRANT_INSTANCE;
  if (!file) throw new Error(`${p.command} needs the instance named: --instance <file> or WARRANT_INSTANCE. It has no default, and nothing was read or sent`);
  if (!existsSync(file)) throw new Error(`there is no instance file ${file}`);
  const inst = loadInstance(file);
  if (!inst.deployed) throw new Error(`${file} names no deployed instance`);
  const reference = loadInstance(join(root, "reference", "testnet.json"));
  return { inst, where: { file, reference: reference.deployed && reference.contract === inst.contract, of: reference.deployed ? { contract: reference.contract, registry: reference.registry, auditorId: reference.auditorId } : null, option: given === undefined ? "" : ` --instance ${/\s/.test(given) ? `"${given}"` : given}` } };
}

const instanceLine = (w: Where): string => `instance  ${w.file}${w.reference ? ": this is the REFERENCE instance of the repository (reference/testnet.json)" : ""}`;

/** How many times the registry is read for a transaction to show. */
const READS = 20;

/** The registry and the auditor id are the contract's own configuration, not a file's. */
export async function readTarget(contract: string, port: RenouncePort): Promise<Target> {
  const c = await port.contract(contract);
  if (c.registry === null || c.auditorId === null) throw new Error(`the registry and the auditor id in the configuration of ${contract} could not be read`);
  const access = await readRegistryAccess(c.registry, c.auditorId, port);
  return { contract, wasm: c.wasm, access, groupKey: await port.groupKey(contract), registryKey: await port.registryKey(c.registry, c.auditorId) };
}

/** The registry must be a v0.8.0 one and the contract a build of this repository: the manager role is for any auditor id. */
function checkBuilds(t: Target, builds: ReadonlySet<string>): void {
  const build = t.access.wasm === null ? undefined : REGISTRY_BUILDS[t.access.wasm];
  if (!build) throw new Error(`the registry ${t.access.registry} runs ${t.access.wasm === null ? "no plain Wasm" : `wasm ${t.access.wasm}`}, not a build whose roles are known here: nothing is sent`);
  if (build === "#983") throw new Error(`the registry ${t.access.registry} is a #983 one: an auditor id bound to the contract is out of every manager's and admin's reach already (npm run operator -- bind)`);
  if (t.wasm === null || !builds.has(t.wasm)) throw new Error(`the contract ${t.contract} runs ${t.wasm === null ? "no plain Wasm" : `wasm ${t.wasm}`}, not a build pinned by this repository: it must not hold the registry's manager role alone`);
}

const judged = (t: Target, access: RegistryAccess, builds: ReadonlySet<string>) => registryAccessLines(access, t.contract, builds);

/** Decides, or throws why it must not be done. */
export function planRenounce(t: Target, operator: string, builds: ReadonlySet<string>): RenouncePlan {
  checkBuilds(t, builds);
  const { access: a } = t;
  if (!a.managers.includes(t.contract)) throw new Error(`the contract ${t.contract} is not a manager of the registry ${a.registry}: renouncing now would leave nobody who can write its key. Run npm run operator -- grant first`);
  if (t.groupKey === null) throw new Error("the guardians have not made the key yet: finish the key ceremony before renouncing");
  if (t.registryKey !== t.groupKey) throw new Error(`the registry's key of auditor id ${a.auditorId} is not the guardians' key yet: run npm run operator -- finalize-key before renouncing`);
  const steps: RenouncePlan["steps"] = [...(a.managers.includes(operator) ? (["manager"] as const) : []), ...(a.admin === operator ? (["admin"] as const) : [])];
  const after = judged(t, { ...a, admin: a.admin === operator ? null : a.admin, managers: a.managers.filter((m) => m !== operator) }, builds);
  const left = after.filter((l) => l.verdict !== "ok" && l.verdict !== "info");
  if (left.length) throw new Error(`renouncing as ${operator} would not be enough, so nothing is sent: ${left.map((l) => l.text).join("; ")}`);
  const code = createHash("sha256").update(JSON.stringify(["renounce", t.contract, t.wasm, a.registry, a.auditorId, operator, steps, a.admin, [...a.managers].sort(), t.groupKey])).digest("hex").slice(0, 8);
  return { ...t, operator, steps, code };
}

export function renounceSummary(p: RenouncePlan, where: Where): string[] {
  const { registry, auditorId, contracts } = p.access;
  const rest = p.access.managers.filter((m) => m !== p.contract && m !== p.operator);
  const others = rest.length;
  const ids = [...new Set(rest.map((m) => contracts[m]?.auditorId ?? null).filter((x) => x !== null))].sort((x, y) => x - y);
  const shared = where.of?.registry === registry ? `: this is the registry of the REFERENCE instance of the repository (reference/testnet.json: contract ${where.of.contract}, auditor id ${where.of.auditorId})` : "";
  const does = { manager: "renounce_role(manager): this account can no longer write a key", admin: "renounce_admin: nobody can grant the manager role again" };
  return [
    instanceLine(where),
    `registry  ${registry}${shared}`,
    `contract  ${p.contract} (the quorum's), auditor id ${p.access.auditorId}: a manager of the registry, and its key ${p.groupKey!.slice(0, 16)}... is the registry's`,
    `operator  ${p.operator}, ${p.steps.map((s) => (s === "manager" ? "a manager" : "the admin")).join(" and ")} of the registry`,
    others === 0 ? "others    no other contract is a manager of this registry" : `others    ${others} other ${others === 1 ? "contract is a manager" : "contracts are managers"} of this registry, of auditor id${ids.length === 1 ? "" : "s"} ${ids.join(", ")}: they stay managers, and none can be added after this`,
    "",
    `This is for the WHOLE REGISTRY, not for auditor id ${auditorId} alone: every contract and every auditor id in it is left without an admin${others === 0 ? "" : `, those of the ${others === 1 ? "other contract" : `${others} other contracts`} above included`}${shared && !where.reference ? ", and so is the REFERENCE instance" : ""}.`,
    `This sends ${p.steps.length === 1 ? "one transaction" : "two transactions"}, signed by the operator, and CANNOT be undone by anyone:`,
    ...p.steps.map((s, i) => `  ${i + 1}. ${does[s]}`),
    "Afterwards the key of this auditor id never changes: only the contract can write it, and it writes the key its guardians made. It also means:",
    "  - guardians can still be replaced, with the same key (npm run guardian -- reshare);",
    "  - if two of the three shares are lost or stolen, no new key can take the place of this one;",
    `  - no other auditor id can ever get a key in this registry${others === 0 ? "" : ", except from the contracts above that stay managers, each its own"};`,
    "  - no later build of the contract can take over this id: it needs a new registry and token.",
  ];
}

/** Reads until the registry shows what a transaction did: an RPC node may answer with an earlier ledger. */
async function shows(t: Target, port: RenouncePort, what: string, next: string, ok: (a: RegistryAccess) => boolean): Promise<RegistryAccess> {
  for (let i = 0; i < READS; i += 1) {
    const a = await readRegistryAccess(t.access.registry, t.access.auditorId, port);
    if (ok(a)) return a;
    await port.pause();
  }
  throw new Error(`the registry does not show ${what} after the transaction: nothing more was sent. ${next}`);
}

/** A transaction that failed, or whose answer did not come: it may have gone through. */
async function sent(tx: Promise<string>, next: string): Promise<string> {
  try {
    return await tx;
  } catch (err) {
    throw new Error(`${errorMessage(err)}. ${next}`);
  }
}

/** `confirm` absent: shows, sends nothing. */
export async function renounce(contract: string, operator: string, builds: ReadonlySet<string>, confirm: string | undefined, where: Where, port: RenouncePort, say: (line: string) => void): Promise<"shown" | "renounced" | "nothing-left"> {
  const p = planRenounce(await readTarget(contract, port), operator, builds);
  if (p.steps.length === 0) {
    say(`nothing to renounce: ${judged(p, p.access, builds)[0]!.text}`);
    return "nothing-left";
  }
  if (confirm === undefined) {
    for (const l of renounceSummary(p, where)) say(l);
    say("");
    say(`Nothing was sent. To do it, run: npm run operator -- renounce --confirm ${p.code}${where.option} (the code changes if the registry, the contract or the key does)`);
    return "shown";
  }
  if (confirm.toLowerCase() !== p.code) throw new Error(`${confirm} is not the code of what the registry shows now: run npm run operator -- renounce${where.option} without --confirm, read it again and use its code`);
  // What was sent is in the code: after the first transaction the one just used is refused.
  const next = `Run npm run operator -- renounce${where.option} without --confirm to see where it stands, and use the new code it shows: the code ${p.code} no longer holds once a step went through`;
  for (const s of p.steps) {
    if (s === "manager") {
      say(`the operator's manager role renounced\n  ${await sent(port.renounceManager(p.access.registry), next)}`);
      await shows(p, port, "the operator's manager role gone", next, (a) => !a.managers.includes(operator) && a.managers.includes(contract));
    } else {
      say(`the registry's admin renounced\n  ${await sent(port.renounceAdmin(p.access.registry), next)}`);
      await shows(p, port, "the admin gone", next, (a) => a.admin === null);
    }
  }
  const end = await readTarget(contract, port);
  const lines = judged(end, end.access, builds);
  const wrong = lines.filter((l) => l.verdict !== "ok" && l.verdict !== "info").map((l) => l.text);
  if (end.registryKey !== p.groupKey) wrong.push(`the registry's key of auditor id ${p.access.auditorId} is NOT the guardians' key`);
  if (wrong.length) throw new Error(wrong.join("; "));
  for (const l of lines) say(`checked: ${l.text}`);
  return "renounced";
}

/** Makes the contract a manager and reads it back. False: it already was one, and nothing was sent. */
export async function grant(contract: string, operator: string, builds: ReadonlySet<string>, where: Where, port: RenouncePort, say: (line: string) => void): Promise<boolean> {
  say(instanceLine(where));
  const t = await readTarget(contract, port);
  checkBuilds(t, builds);
  const { access: a } = t;
  if (a.managers.includes(contract)) {
    say(`the contract ${contract} is already a manager of the registry ${a.registry}`);
    return false;
  }
  if (a.admin !== operator) throw new Error(`${operator} is not the registry's admin (${a.admin ?? "it has none"}): only the admin grants the manager role`);
  say(`registry manager role granted to the contract\n  ${await port.grantManager(contract, a.registry)}`);
  await shows(t, port, "the contract as a manager", "Run the same command again to see where it stands", (x) => x.managers.includes(contract));
  say(`checked: the registry ${a.registry} lists ${contract} as a manager`);
  return true;
}

/** The code of --confirm, or none; commands.ts already refused any other option or word. */
export function renounceOptions(p: Parsed): { confirm?: string } {
  const confirm = p.opts.confirm?.at(-1);
  if (confirm !== undefined && !/^[0-9a-f]{8}$/i.test(confirm)) throw new Error("--confirm needs the code of 8 characters that npm run operator -- renounce shows");
  return confirm === undefined ? {} : { confirm };
}

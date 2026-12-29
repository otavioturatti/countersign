/**
 * Who can still replace the key an auditor registry holds for an instance.
 *
 * In OpenZeppelin's registry (v0.8.0) the `manager` role writes the key of
 * any auditor id, so an account that keeps it, or the admin, which grants it,
 * can point future transfers at another key without the quorum. Transfers
 * already made stay encrypted to the key they were made under.
 *
 * What is read: the registry's code, its admin, every holder of `manager`, and
 * the role that administers it, if one was set (set_role_admin), with its
 * holders. Such a role is a warning even when nobody holds it: it can have an
 * administering role of its own, and that one another, whose holder climbs to
 * `manager` with no admin left. The registry's constructor sets none. Another contract that holds `manager` is
 * judged by its code: the Warrant builds of this repository write only the
 * auditor id of their own configuration. With the #983 registry an id bound
 * to a contract is written by that contract only, for good.
 */

import { scValToNative, xdr } from "@stellar/stellar-sdk";
import { ContractError, SimulationError, errorMessage, readContractInstance, rpcServer, simulateRead, u32Val, wasmOf, type RawEntries } from "@warrant/chain";

import type { CheckLine } from "./checks.js";

/** The registry builds whose roles are known here (wasm/SHA256SUMS and wasm/oz-983/SHA256SUMS). */
export const REGISTRY_BUILDS: Readonly<Record<string, "v0.8.0" | "#983">> = {
  b8b247677b7d8148a4f82fabebf787eb0a43f995373adb6cc6e9d3564952c137: "v0.8.0",
  "26551acce3d4dfcbe8273dcb8a00867d141e954ba14e21d461d64d6430af5185": "#983",
};

/** A contract that holds a role: its code, and the registry and auditor id of its own configuration when it has one. */
export interface HolderContract {
  wasm: string | null;
  registry: string | null;
  auditorId: number | null;
}

export interface RegistryAccess {
  registry: string;
  auditorId: number;
  wasm: string | null;
  /** Null: renounced. */
  admin: string | null;
  managers: string[];
  /** The role that administers `manager` (get_role_admin): null when none was set; absent in records from before it was kept, and then nothing is said to be safe. */
  roleAdmin?: string | null;
  /** The holders of that role: they can grant `manager` too. */
  granters: string[];
  /** The address the auditor id is bound to (#983 only). */
  bound: string | null;
  contracts: Record<string, HolderContract>;
}

/** The two reads it makes; the testnet RPC by default, a fake one in tests. */
export interface RegistryPort {
  /** A read-only call by simulation. */
  call(contract: string, fn: string, args: xdr.ScVal[]): Promise<unknown>;
  /** A contract's code and its `Config`, from its instance entry. */
  contract(id: string): Promise<HolderContract>;
}

/** The part of the RPC client the reads need. */
export type RegistryServer = RawEntries & Parameters<typeof simulateRead>[3] & {};

/** The reads through one RPC client; asked for at each read, so that importing this file opens none. */
export const registryPortAt = (server: () => RegistryServer): RegistryPort => ({
  call: async (contract, fn, args) => scValToNative(await simulateRead(contract, fn, args, server())),
  contract: async (id) => {
    const c = await readContractInstance(server(), id);
    const config = c.storage.get("Config");
    const v = config ? (scValToNative(config) as { registry?: unknown; auditor_id?: unknown } | null) : null;
    return { wasm: wasmOf(c.executable), registry: typeof v?.registry === "string" ? v.registry : null, auditorId: typeof v?.auditor_id === "number" ? v.auditor_id : null };
  },
});

export const liveRegistryPort: RegistryPort = registryPortAt(() => rpcServer() as unknown as RegistryServer);

/** The address the #983 registry bound an auditor id to, or null when nobody bound it. */
export async function readBound(registry: string, auditorId: number, port: RegistryPort): Promise<string | null> {
  try {
    return ((await port.call(registry, "get_auditor", [u32Val(auditorId)])) as string | null | undefined) ?? null;
  } catch (err) {
    // An id nobody bound; a failure of the RPC itself is not that.
    if (!(err instanceof ContractError || err instanceof SimulationError)) throw err;
    return null;
  }
}

/** Throws when anything of it cannot be read: a partial list would pass for a whole one. */
export async function readRegistryAccess(registry: string, auditorId: number, port: RegistryPort = liveRegistryPort): Promise<RegistryAccess> {
  const role = (name: string) => xdr.ScVal.scvSymbol(name);
  const members = async (name: string): Promise<string[]> => {
    const n = Number(await port.call(registry, "get_role_member_count", [role(name)]));
    if (!Number.isSafeInteger(n) || n < 0) throw new Error(`the registry gave no number of holders of ${name}`);
    const out: string[] = [];
    for (let i = 0; i < n; i += 1) out.push(String(await port.call(registry, "get_role_member", [role(name), u32Val(i)])));
    return out;
  };
  const { wasm } = await port.contract(registry);
  const admin = (await port.call(registry, "get_admin", [])) as string | null | undefined;
  const managers = await members("manager");
  const over = (await port.call(registry, "get_role_admin", [role("manager")])) as string | null | undefined;
  const granters = over ? await members(over) : [];
  const bound = wasm !== null && REGISTRY_BUILDS[wasm] === "#983" ? await readBound(registry, auditorId, port) : null;
  const contracts: RegistryAccess["contracts"] = {};
  for (const id of new Set([admin, ...managers, ...granters])) if (id?.startsWith("C")) contracts[id] = await port.contract(id);
  return { registry, auditorId, wasm, admin: admin ?? null, managers, roleAdmin: over ?? null, granters, bound, contracts };
}

const list = (xs: string[]): string => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** `contract`: the quorum's. `builds`: the SHA-256 of this repository's Warrant builds. `label` names the instance when a run checks several. */
export function registryAccessLines(a: RegistryAccess, contract: string, builds: ReadonlySet<string>, label = ""): CheckLine[] {
  const at = label ? `${label}: ` : "";
  const id = a.auditorId;
  const build = a.wasm === null ? undefined : REGISTRY_BUILDS[a.wasm];
  if (!build) return [{ verdict: "unchecked", text: `${at}who can replace the registry's key was NOT checked: the registry ${a.registry} runs ${a.wasm === null ? "no plain Wasm" : `wasm ${a.wasm}`}, not a build whose roles are known here` }];
  if (a.bound !== null) {
    return [
      a.bound === contract
        ? { verdict: "ok", text: `${at}nobody but the quorum's contract can replace the key of auditor id ${id}: the #983 registry bound the id to it, for good, and takes a key for it from no manager and no admin` }
        : { verdict: "fail", text: `${at}the registry bound auditor id ${id} to ${a.bound}, not to the quorum's contract ${contract}: only that address can replace its key` },
    ];
  }
  const how = build === "#983" ? `bind auditor id ${id}, which is not bound yet, to an address of its choice` : `replace the registry's key of auditor id ${id}`;
  const lines: CheckLine[] = [];
  const powers = new Map<string, string[]>();
  const add = (who: string, what: string) => powers.set(who, [...(powers.get(who) ?? []), what]);
  if (a.admin !== null) add(a.admin, "the registry's admin, which grants the manager role");
  for (const g of a.granters) add(g, "a holder of the role that grants manager");
  for (const m of a.managers) add(m, "a manager");
  powers.delete(contract);
  const own: number[] = [];
  for (const [who, what] of powers) {
    const c = a.contracts[who];
    if (c && c.wasm !== null && builds.has(c.wasm) && c.registry !== null && c.auditorId !== null && (c.registry !== a.registry || c.auditorId !== id)) {
      own.push(c.auditorId);
      continue;
    }
    lines.push({
      verdict: "warn",
      text: c
        ? `${at}the contract ${who} is ${list(what)}, and nothing here shows that its code cannot ${how}`
        : `${at}the account ${who} can still ${how} without the quorum: it is ${list(what)}. Transfers made after that would be encrypted to a key of its choice; those already made stay under the quorum's key`,
    });
  }
  if (a.roleAdmin) lines.push({ verdict: "warn", text: `${at}the registry lets the holders of the role ${a.roleAdmin} grant the manager role (set_role_admin), with or without an admin: whoever holds it, or comes to hold it through a role that administers it in turn, can ${how} without the quorum` });
  if (a.roleAdmin === undefined) lines.push({ verdict: "unchecked", text: `${at}whether a role of the registry grants the manager role was NOT checked: this record does not say` });
  if (own.length) lines.push({ verdict: "info", text: `${at}${own.length} other ${own.length === 1 ? "contract holds" : "contracts hold"} the manager role and cannot replace this key: each runs a Countersign build of this repository, which writes only its own auditor id (${[...new Set(own)].sort((x, y) => x - y).join(", ")})` });
  if (!lines.some((l) => l.verdict !== "info")) lines.unshift({ verdict: "ok", text: `${at}nobody but the quorum's contract can replace the registry's key of auditor id ${id}: the registry has no admin, no account holds a role that writes it, and no role grants that one` });
  return lines;
}

/** Reads the registry a Warrant contract is configured with. */
export type AccessReader = (contract: string) => Promise<RegistryAccess>;

export const readAccessOf = async (contract: string, port: RegistryPort = liveRegistryPort): Promise<RegistryAccess> => {
  const c = await port.contract(contract);
  if (c.registry === null || c.auditorId === null) throw new Error(`the registry and the auditor id in the configuration of ${contract} could not be read`);
  return readRegistryAccess(c.registry, c.auditorId, port);
};

/** Reads and judges; a read that fails is a fact not checked. */
export async function registryLines(where: { contract: string; label?: string }, builds: ReadonlySet<string>, read: AccessReader = (c) => readAccessOf(c)): Promise<CheckLine[]> {
  try {
    return registryAccessLines(await read(where.contract), where.contract, builds, where.label);
  } catch (err) {
    return [{ verdict: "unchecked", text: `${where.label ? `${where.label}: ` : ""}who can replace the registry's key was NOT checked: ${errorMessage(err)}` }];
  }
}

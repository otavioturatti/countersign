/**
 * The page's reads for the command line's check of who can still replace the
 * registry's key (packages/tools/src/registry-access.ts): the same function
 * decides what to ask and what the answers mean; here is only how a browser
 * asks. In the bundle that file's arguments are already this page's ScVal
 * (shim/); under Node they are the Stellar SDK's, and are converted.
 */

import { ContractError, SimulationError } from "@warrant/chain";

import { NOT_PLAIN_WASM, executableOf, wasmOf } from "../../packages/chain/src/executable.js";
import type { CheckLine, Pinned } from "../../packages/tools/src/checks.js";
import { readAccessOf, registryLines, type HolderContract, type RegistryPort } from "../../packages/tools/src/registry-access.js";

import { ContractFailure, HostFailure, simulateRead } from "./reader.js";
import { pool, type Rpc } from "./rpc.js";
import { contractInstanceKey, decodeContractData, decodeScVal, decodeStrKey, fromBase64, sym, toNative, u32, type ScVal } from "./xdr.js";

const own = (v: unknown): ScVal => (typeof (v as { toXDR?: unknown }).toXDR === "function" ? decodeScVal((v as { toXDR: (f: "base64") => string }).toXDR("base64")) : (v as ScVal));

/** The key of a contract's storage as the command line names it: `Config` alone or in a one-item vector. */
function isConfig(k: ScVal): boolean {
  const v = toNative(k);
  return v === "Config" || (Array.isArray(v) && v.length === 1 && v[0] === "Config");
}

export function registryPort(rpc: Rpc): RegistryPort {
  return {
    call: async (contract, fn, args) => {
      try {
        return await simulateRead(rpc, contract, fn, args.map(own));
      } catch (err) {
        if (err instanceof ContractFailure) throw new ContractError(err.code, fn);
        if (err instanceof HostFailure) throw new SimulationError(err.message);
        throw err;
      }
    },
    contract: async (id): Promise<HolderContract> => {
      const e = ((await rpc("getLedgerEntries", { keys: [contractInstanceKey(id)] })) as { entries?: { xdr: string }[] }).entries?.[0];
      if (!e) return { wasm: null, registry: null, auditorId: null };
      const wasm = wasmOf(executableOf(fromBase64(e.xdr), decodeStrKey(id).payload));
      if (wasm === null || wasm === NOT_PLAIN_WASM) return { wasm, registry: null, auditorId: null };
      const { val } = decodeContractData(e.xdr);
      const config = val.t === "instance" ? val.storage?.find((x) => isConfig(x.key)) : undefined;
      const v = config ? (toNative(config.val) as { registry?: unknown; auditor_id?: unknown } | null) : null;
      return { wasm, registry: typeof v?.registry === "string" ? v.registry : null, auditorId: typeof v?.auditor_id === "number" ? v.auditor_id : null };
    },
  };
}

/** The questions the check will ask, in parallel instead of one by one. Only the time depends on it: it needs an `rpc` that remembers its answers. */
export async function askRegistryAhead(rpc: Rpc, registry: string): Promise<void> {
  const port = registryPort(rpc);
  const read = (fn: string, args: ScVal[] = []) => simulateRead(rpc, registry, fn, args);
  try {
    const manager = sym("manager");
    const [count] = await Promise.all([read("get_role_member_count", [manager]), read("get_admin"), read("get_role_admin", [manager]), port.contract(registry)]);
    await pool(
      Array.from({ length: Math.min(Number(count), 100) }, (_, i) => async () => {
        const who = String(await read("get_role_member", [manager, u32(i)]));
        if (who.startsWith("C")) await port.contract(who);
      }),
      8,
    );
  } catch {
    // The check asks again and says what it could not read.
  }
}

/** The command line's lines about the registry of `contract`, read now. A read that fails is a check not made, never a missing line. */
export const accessLines = (rpc: Rpc, contract: string, pins: readonly Pinned[]): Promise<CheckLine[]> => registryLines({ contract }, new Set(pins.map((p) => (typeof p === "string" ? p : p.sha256))), (c) => readAccessOf(c, registryPort(rpc)));

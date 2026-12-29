/**
 * The page's reads for npm run inspect (packages/tools/src/inspect.ts): the
 * same function decides what to ask and what the answers mean; here is only
 * how a browser asks the testnet.
 */

import { inspectToken, type Inspection, type InspectPort } from "../../packages/tools/src/inspect.js";

import { contractRead, latestLedger } from "./reader.js";
import { PAGE_PINS, PAGE_TOKEN_PINS } from "./recheck.js";
import { askRegistryAhead, registryPort } from "./registry.js";
import type { Rpc } from "./rpc.js";
import { accountKey, contractDataKey, decodeAccount, decodeContractData, encodeScVal, sym, toHex, u32, type ScVal } from "./xdr.js";

const keyOf = (id: number): ScVal => ({ t: "vec", v: [sym("Key"), u32(id)] });
const entries = async (rpc: Rpc, keys: string[]): Promise<{ xdr: string }[]> => ((await rpc("getLedgerEntries", { keys })) as { entries?: { xdr: string }[] }).entries ?? [];

export function inspectPort(rpc: Rpc): InspectPort {
  return {
    ...registryPort(rpc),
    ledger: async () => (await latestLedger(rpc)).sequence,
    token: async (id) => {
      const c = await contractRead(rpc, id);
      const named = (key: string): string | null => {
        const v = c.storage.get(key);
        return v?.t === "address" ? v.v : null;
      };
      return { executable: c.executable, auditor: named("Auditor"), verifier: named("Verifier") };
    },
    keys: async (registry, ids) => {
      const out: { id: number; key: string }[] = [];
      // The RPC takes 200 keys in one call.
      for (let i = 0; i < ids.length; i += 200) {
        const some = ids.slice(i, i + 200);
        const asked = new Map(some.map((id) => [encodeScVal(keyOf(id)), id]));
        for (const e of await entries(rpc, some.map((id) => contractDataKey(registry, keyOf(id))))) {
          const d = decodeContractData(e.xdr);
          const id = d.contract === registry ? asked.get(encodeScVal(d.key)) : undefined;
          if (id === undefined || d.val.t !== "bytes") throw new Error("the RPC answered with an entry that is not an auditor key of this registry");
          out.push({ id, key: toHex(d.val.v) });
        }
      }
      return out;
    },
    account: async (id) => {
      const e = (await entries(rpc, [accountKey(id)]))[0];
      if (!e) return null;
      const a = decodeAccount(e.xdr);
      if (a.address !== id) throw new Error("the RPC answered with another account");
      return { weights: a.weights, needs: a.thresholds[2]! };
    },
  };
}

/** `rpc` must remember its answers (onceEach): the registry's roles are asked for ahead, in parallel. */
export async function inspect(rpc: Rpc, token: string): Promise<Inspection> {
  const port = inspectPort(rpc);
  return inspectToken(token, { ...port, token: async (id) => {
    const t = await port.token(id);
    if (t.auditor) void askRegistryAhead(rpc, t.auditor);
    return t;
  } }, { tokenWasm: PAGE_TOKEN_PINS.tokenWasm, builds: PAGE_PINS });
}

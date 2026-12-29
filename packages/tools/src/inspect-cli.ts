/**
 * npm run inspect: who can replace the auditor key that reads the transfers of any confidential token.
 *
 *   npm run inspect -- --token <C...>                      on the testnet
 *   npm run inspect -- --token <C...> --network mainnet    on the mainnet, by its public RPC
 *   ... --rpc <url>                                        another RPC of the same network
 *   ... --json                                             the answer as JSON
 *
 * Read-only: ledger entries and unsigned simulations. It says whether the
 * contract is OpenZeppelin's confidential token (by its code), which auditor
 * registry it uses, the auditor keys there, who can replace them (the
 * registry's admin and managers, accounts or contracts), and a verdict in
 * one line. Exit code 0 with a verdict, 1 when the address is not such a
 * token or nothing is there, 2 on bad usage or a network that did not
 * answer, 3 when it could not tell, for one of the keys at least.
 */

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { Address, Contract, StrKey, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { TESTNET, errorMessage, readContractInstance, retrying, tokenPins, warrantPins } from "@warrant/chain";

import { MAINNET, MAINNET_RPC } from "./check-mainnet.js";
import { REPO_ROOT } from "./infra.js";
import { exitCode, inspectToken, inspectionLines, type InspectPins, type InspectPort } from "./inspect.js";
import { registryPortAt, type RegistryServer } from "./registry-access.js";
import { bold, stdout, type Sink } from "./ui.js";
import { readLine } from "./usage.js";

export const NETWORKS = {
  testnet: { passphrase: TESTNET.passphrase, rpc: TESTNET.rpcUrl },
  mainnet: { passphrase: MAINNET, rpc: MAINNET_RPC },
} as const;
export type Network = keyof typeof NETWORKS;

export interface InspectArgs {
  token: string;
  network: Network;
  rpc: string;
  json: boolean;
}

export function parseInspectArgs(argv: string[]): InspectArgs | "help" {
  const l = readLine(argv, "inspect", { flags: ["--json"], values: ["--token", "--network", "--rpc"] });
  if (l.kind === "help") return "help";
  if (l.kind === "bad") throw new Error(l.message);
  const value = (name: string): string | undefined => {
    const i = argv.findIndex((a) => a === name || a.startsWith(`${name}=`));
    return i < 0 ? undefined : argv[i] === name ? argv[i + 1] : argv[i]!.slice(name.length + 1);
  };
  const token = value("--token");
  if (!token) throw new Error("say which token: npm run inspect -- --token <C...>");
  if (StrKey.isValidEd25519PublicKey(token)) throw new Error(`${token} is an account; a token is a contract, and its address starts with C`);
  if (!StrKey.isValidContract(token)) throw new Error(`${token} is not a contract address: 56 characters starting with C, copied whole`);
  const network = value("--network") ?? "testnet";
  if (!Object.hasOwn(NETWORKS, network)) throw new Error(`--network takes testnet or mainnet, not ${network}`);
  const url = value("--rpc") ?? NETWORKS[network as Network].rpc;
  if (!/^https?:$/.test(URL.canParse(url) ? new URL(url).protocol : "")) throw new Error(`--rpc takes the https address of an RPC, not ${url}`);
  return { token, network: network as Network, rpc: url, json: argv.includes("--json") };
}

/** The part of the RPC client the command uses: all of it reads. */
export type InspectServer = RegistryServer & Pick<rpc.Server, "getNetwork" | "getLatestLedger">;

const addressIn = (v: xdr.ScVal | undefined): string | null => (v?.switch().name === "scvAddress" ? Address.fromScVal(v).toString() : null);

export function inspectPort(server: InspectServer): InspectPort {
  const keyOf = (registry: string, id: number) =>
    xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Contract(registry).address().toScAddress(), key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Key"), xdr.ScVal.scvU32(id)]), durability: xdr.ContractDataDurability.persistent() }));
  return {
    ...registryPortAt(() => server),
    ledger: async () => (await server.getLatestLedger()).sequence,
    token: async (id) => {
      const c = await readContractInstance(server, id);
      return { executable: c.executable, auditor: addressIn(c.storage.get("Auditor")), verifier: addressIn(c.storage.get("Verifier")) };
    },
    keys: async (registry, ids) => {
      const out: { id: number; key: string }[] = [];
      // The RPC takes 200 keys in one call.
      for (let i = 0; i < ids.length; i += 200) {
        const asked = new Map(ids.slice(i, i + 200).map((id) => [keyOf(registry, id).toXDR("base64"), id]));
        for (const e of (await server._getLedgerEntries(...ids.slice(i, i + 200).map((id) => keyOf(registry, id)))).entries ?? []) {
          const d = xdr.LedgerEntryData.fromXDR(e.xdr, "base64").contractData();
          // Which id an entry is of comes from the entry itself, and it must be one that was asked for.
          const id = asked.get(xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: d.contract(), key: d.key(), durability: d.durability() })).toXDR("base64"));
          if (id === undefined || d.val().switch().name !== "scvBytes") throw new Error("the RPC answered with an entry that is not an auditor key of this registry");
          out.push({ id, key: Buffer.from(scValToNative(d.val()) as Uint8Array).toString("hex") });
        }
      }
      return out;
    },
    account: async (id) => {
      const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: xdr.PublicKey.publicKeyTypeEd25519(StrKey.decodeEd25519PublicKey(id)) }));
      const e = (await server._getLedgerEntries(key)).entries?.[0];
      if (!e) return null;
      const a = xdr.LedgerEntryData.fromXDR(e.xdr, "base64").account();
      if (StrKey.encodeEd25519PublicKey(a.accountId().ed25519()) !== id) throw new Error(`the RPC answered with another account than ${id}`);
      const [master, , medium] = a.thresholds();
      return { weights: [master!, ...a.signers().map((s) => s.weight())], needs: medium! };
    },
  };
}

export const repoPins = (root = REPO_ROOT): InspectPins => ({ tokenWasm: tokenPins(root).tokenWasm, builds: warrantPins(root) });

export async function runInspect(a: InspectArgs, server: InspectServer, out: Sink = stdout, pins = repoPins()): Promise<number> {
  const { passphrase } = await server.getNetwork();
  if (passphrase !== NETWORKS[a.network].passphrase) throw new Error(`this RPC serves "${passphrase}", not the ${a.network}`);
  const r = await inspectToken(a.token, inspectPort(server), pins);
  if (a.json) out(JSON.stringify({ network: a.network, ...r }, null, 2));
  else for (const l of inspectionLines(r, a.network)) out(l.startsWith("verdict: ") ? bold(l) : l);
  return exitCode(r);
}

async function main(): Promise<void> {
  let a: InspectArgs | "help";
  try {
    a = parseInspectArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`error: ${errorMessage(err)}\n`);
    process.exitCode = 2;
    return;
  }
  if (a === "help") {
    process.stdout.write(`${readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]!.replace(/^\/\*\*?\r?\n|^ \* ?/gm, "").trimEnd()}\n`);
    return;
  }
  try {
    process.exitCode = await runInspect(a, retrying(new rpc.Server(a.rpc, { allowHttp: a.rpc.startsWith("http:") })) as unknown as InspectServer);
  } catch (err) {
    process.stderr.write(`could not read the ${a.network}: ${errorMessage(err)}\n`);
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();

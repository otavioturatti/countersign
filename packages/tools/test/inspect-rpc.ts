/**
 * Recorded RPC answers for the tests of npm run inspect: this file, run by
 * itself, reads the network and writes them (fixtures/inspect.json);
 * replayServer answers the same requests offline. What is kept is what the RPC
 * client returned before any decoding by the command: ledger entries as XDR,
 * and the value or the error of a simulation. Read-only.
 *
 *   npx tsx packages/tools/test/inspect-rpc.ts
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import { Address, rpc, scValToNative, xdr, type Transaction } from "@stellar/stellar-sdk";
import { retrying } from "@warrant/chain";

import { NETWORKS, runInspect, type InspectServer, type Network } from "../src/inspect-cli.js";

export const FIXTURE = join(import.meta.dirname, "fixtures/inspect.json");

export interface Case {
  network: Network;
  token: string;
}

export const CASES = {
  /** reference/testnet.json: its operator gave up the registry's admin and manager roles. */
  reference: { network: "testnet", token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO" },
  /** reference/three-people.json. */
  threePeople: { network: "testnet", token: "CC73TZ2FUUNRK3ONEIXNTICNTODEIS6K6JZLXVMGCFKAGVYRQ6VTV7DX" },
  /** reference/checked.json: its operator is still the registry's admin. */
  operatorAdmin: { network: "testnet", token: "CABV7N2ATSCQUTLPJOBIKZN2ROD6YX6W7LDOT2QEPCWOIXBWCXWMTPWR" },
  /** reference/machines-testnet.json: a registry with our fix for #983, which bound the id. */
  bound: { network: "testnet", token: "CDY26MENZ2LHKOVRIRPI2BX7BVVU6L5WXVXT5S3BDSHOJXZMVWZEVM3B" },
  /** The reference instance's registry: a contract, and not a token. */
  notAToken: { network: "testnet", token: "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU" },
  /** The mainnet token asked for on the testnet: a valid address with nothing there. */
  nothingThere: { network: "testnet", token: "CBMEYDHUGZRLMDI5H6URYGZ2XNBBQDQG7C6Z3JXYRMTADX6F24RXVDW4" },
  /** The mainnet deployment npm run check-mainnet reads. */
  mainnet: { network: "mainnet", token: "CBMEYDHUGZRLMDI5H6URYGZ2XNBBQDQG7C6Z3JXYRMTADX6F24RXVDW4" },
} as const satisfies Record<string, Case>;
export type CaseName = keyof typeof CASES;

type Calls = Record<string, unknown>;
export interface Recorded {
  note: string;
  recordedAt: string;
  cases: Record<CaseName, Calls>;
}

const entriesKey = (keys: xdr.LedgerKey[]): string => {
  const all = keys.map((k) => k.toXDR("base64"));
  return `entries ${all.length <= 2 ? all.join(" ") : `${all.length} keys, sha256 ${createHash("sha256").update(all.join(" ")).digest("hex")}`}`;
};
const callKey = (tx: Transaction): string => {
  const op = tx.operations[0] as unknown as { func: xdr.HostFunction };
  const c = op.func.invokeContract();
  return `simulate ${Address.fromScAddress(c.contractAddress()).toString()} ${c.functionName().toString()}(${c.args().map((a) => String(scValToNative(a))).join(", ")})`;
};

export function recordingServer(server: InspectServer, calls: Calls): InspectServer {
  return {
    getNetwork: async () => (calls.network = await server.getNetwork()) as rpc.Api.GetNetworkResponse,
    getLatestLedger: async () => {
      const { id, sequence, protocolVersion } = await server.getLatestLedger();
      return (calls.ledger = { id, sequence, protocolVersion }) as rpc.Api.GetLatestLedgerResponse;
    },
    _getLedgerEntries: async (...keys) => {
      const r = await server._getLedgerEntries(...keys);
      calls[entriesKey(keys)] = (r.entries ?? []).map((e) => e.xdr);
      return r;
    },
    simulateTransaction: async (tx, ...rest) => {
      const r = await server.simulateTransaction(tx, ...rest);
      calls[callKey(tx as Transaction)] = rpc.Api.isSimulationError(r) ? { error: r.error } : { retval: (r as rpc.Api.SimulateTransactionSuccessResponse).result!.retval.toXDR("base64") };
      return r;
    },
  };
}

/** Answers from a recording; a request it does not hold fails the test. */
export function replayServer(calls: Calls): InspectServer {
  const get = <T>(k: string): T => {
    if (!(k in calls)) throw new Error(`not recorded: ${k}`);
    return structuredClone(calls[k]) as T;
  };
  return {
    getNetwork: async () => get("network"),
    getLatestLedger: async () => get("ledger"),
    _getLedgerEntries: async (...keys) => ({ entries: get<string[]>(entriesKey(keys)).map((x) => ({ xdr: x })) }),
    simulateTransaction: async (tx) => {
      const r = get<{ error?: string; retval?: string }>(callKey(tx as Transaction));
      return (r.error !== undefined ? { error: r.error, events: [] } : { result: { auth: [], retval: xdr.ScVal.fromXDR(r.retval!, "base64") }, transactionData: {} }) as unknown as rpc.Api.SimulateTransactionResponse;
    },
  };
}

export const recorded = (): Recorded => JSON.parse(readFileSync(FIXTURE, "utf8")) as Recorded;

async function main(): Promise<void> {
  const cases = {} as Recorded["cases"];
  for (const [name, c] of Object.entries(CASES) as [CaseName, Case][]) {
    cases[name] = {};
    const server = retrying(new rpc.Server(NETWORKS[c.network].rpc)) as unknown as InspectServer;
    process.stdout.write(`${name}:\n`);
    await runInspect({ ...c, rpc: "", json: false }, recordingServer(server, cases[name]), (l) => l.startsWith("verdict") && process.stdout.write(`  ${l}\n`));
  }
  const r: Recorded = { note: "Answers of the public testnet and mainnet RPC to npm run inspect, recorded by packages/tools/test/inspect-rpc.ts; replayed by inspect.test.ts.", recordedAt: new Date().toISOString(), cases };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(r, null, 1)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

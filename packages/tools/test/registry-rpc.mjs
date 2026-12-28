/**
 * Preloaded into npm run operator under test: the RPC client answers from here
 * with a registry whose admin and manager is the operator, and a quorum's
 * contract that is a manager too (REGISTRY_WORLD, JSON). Every method the
 * command uses is written to stderr, and one that sends ends the process with
 * code 98. With no-network.mjs before it, nothing else can go out.
 */
import { writeSync } from "node:fs";

import { Address, Contract, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";

const w = JSON.parse(process.env.REGISTRY_WORLD);
const said = (line) => writeSync(2, `RPC: ${line}\n`);
const bytes = (hex) => xdr.ScVal.scvBytes(Buffer.from(hex, "hex"));
const struct = (o) => xdr.ScVal.scvMap(Object.keys(o).sort().map((k) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: o[k] })));
const address = (a) => new Address(a).toScVal();

const READS = {
  get_admin: () => address(w.operator),
  get_role_admin: () => xdr.ScVal.scvVoid(),
  get_role_member_count: () => xdr.ScVal.scvU32(2),
  get_role_member: (_role, i) => address([w.operator, w.contract][i]),
  get_key: () => bytes(w.key),
  group_key: () => struct({ epoch: xdr.ScVal.scvU32(1), key: bytes(w.key), verification: xdr.ScVal.scvVec(w.verification.map(bytes)), in_registry: xdr.ScVal.scvBool(true), rotated: xdr.ScVal.scvBool(false) }),
};

const server = rpc.Server.prototype;
server.simulateTransaction = async (tx) => {
  const call = tx.operations[0].func.invokeContract();
  const fn = call.functionName().toString();
  said(`simulateTransaction ${fn}`);
  return { _parsed: true, id: "1", latestLedger: 1, events: [], transactionData: {}, minResourceFee: "0", result: { auth: [], retval: READS[fn](...call.args().map((a) => scValToNative(a))) } };
};
server._getLedgerEntries = async (...keys) => {
  said("getLedgerEntries");
  const data = keys[0].contractData();
  if (data.key().switch().name !== "scvLedgerKeyContractInstance") return { entries: [], latestLedger: 1 };
  const id = Address.fromScAddress(data.contract()).toString();
  const storage = id === w.contract ? [new xdr.ScMapEntry({ key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Config")]), val: struct({ registry: address(w.registry), auditor_id: xdr.ScVal.scvU32(0) }) })] : [];
  const val = xdr.ScVal.scvContractInstance(new xdr.ScContractInstance({ executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.from(id === w.contract ? w.wasm : w.registryWasm, "hex")), storage }));
  const entry = xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({ ext: new xdr.ExtensionPoint(0), contract: new Contract(id).address().toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent(), val }));
  return { entries: [{ xdr: entry.toXDR("base64") }], latestLedger: 1 };
};
for (const name of ["getAccount", "prepareTransaction", "sendTransaction"]) {
  server[name] = async (tx) => {
    said(`${name}${typeof tx === "string" ? "" : ` ${tx.operations[0].func.invokeContract().functionName()}`}`);
    process.exit(98);
  };
}

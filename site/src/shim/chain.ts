/**
 * Stands in for @warrant/chain in the page's bundle: the verifier's checks
 * (packages/tools/src/checks.ts) need only the network constants, the
 * words for an executable that is not a plain Wasm hash, and the rules a
 * confidential token is judged by (token-rules.ts, no I/O); the check of the
 * registry's roles needs the error types and a u32. The rest
 * of the chain package is the testnet client of the commands, built on the
 * Stellar SDK.
 */

export { TESTNET, explorerTx, explorerContract, explorerAccount } from "../../../packages/chain/src/network.js";
export { NOT_PLAIN_WASM, notPlainWasm, wasmOf, type Executable } from "../../../packages/chain/src/executable.js";
export { tokenProblem, tokenProblemText, type TokenPins, type TokenWiring } from "../../../packages/chain/src/token-rules.js";
export { ContractError, SimulationError, errorMessage } from "../../../packages/chain/src/errors.js";
export { u32 as u32Val } from "../xdr.js";

// The command line's own reads of the registry: the page gives the check its reads instead (registry.ts).
const unavailable = (what: string) => (): never => {
  throw new Error(`${what} is not part of the transparency page`);
};
export const readContractInstance = unavailable("readContractInstance");
export const rpcServer = unavailable("rpcServer");
export const simulateRead = unavailable("simulateRead");

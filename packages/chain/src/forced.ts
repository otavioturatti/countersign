/**
 * Sending a call the contract refuses, on purpose, so that the refusal is a
 * transaction in a ledger (npm run attacks). Every other write goes through
 * submitOp, which simulates first and stops at a contract error: a refused
 * call never reaches the network that way.
 *
 * A Soroban transaction must declare what it reads, what it may spend and who
 * authorized it, and a failing simulation returns none of that. Here:
 *
 *   resources      come from a twin: a valid call that reads the same entries
 *                  (its simulation, or a transaction already in a ledger),
 *                  with a margin and the keys only the attack reads
 *   authorization  is written by hand for the attack's own call: the caller
 *                  is the source of the transaction, which signs it
 *
 * A wrong footprint or a missing authorization would also fail on chain, and
 * would prove nothing. So the attack itself is simulated with authorization
 * enforced and sent only if the contract gives the expected error, and the
 * diagnostic events of the failed transaction are read back: anything but the
 * contract's own expected code there is an error of this run. Those events
 * come from the RPC node, which records them as it applies the ledger. The
 * ledger itself keeps only that the call trapped, not the code.
 */

import { Address, BASE_FEE, Contract, Operation, SorobanDataBuilder, TransactionBuilder, rpc, xdr, type Account, type Keypair, type Transaction } from "@stellar/stellar-sdk";

import { ERROR_NAMES, contractErrorCode, errorMessage } from "./errors.js";
import { TESTNET } from "./network.js";
import { symVal, vecVal } from "./scval.js";
import { describeSimulationFailure } from "./simulate.js";
import { MAX_TX_FEE, backoffMs, rawRpc, rpcServer, type RawRpc } from "./tx.js";

export interface ForcedCall {
  contract: string;
  method: string;
  args: xdr.ScVal[];
  /** Whether the function asks for the caller's authorization (require_auth of the transaction's source). */
  callerAuth: boolean;
}

/** The part of the RPC a forced call needs (a fake one in tests). */
export interface ForcedPort {
  getAccount(address: string): Promise<Account>;
  simulateTransaction: rpc.Server["simulateTransaction"];
  sendTransaction(tx: Transaction): Promise<rpc.Api.SendTransactionResponse>;
  raw: RawRpc;
}

export function forcedPort(): ForcedPort {
  const s = rpcServer();
  return {
    getAccount: (a) => s.getAccount(a),
    simulateTransaction: (...a) => s.simulateTransaction(...a),
    sendTransaction: (tx) => s.sendTransaction(tx),
    raw: rawRpc,
  };
}

/** The persistent entry `DataKey::name(args)` of a Warrant instance. */
export function warrantDataKey(contract: string, name: string, ...args: xdr.ScVal[]): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({ contract: new Address(contract).toScAddress(), key: vecVal([symVal(name), ...args]), durability: xdr.ContractDataDurability.persistent() }),
  );
}

/** The authorization of exactly this call by the transaction's source account. */
export function sourceAuth(c: ForcedCall): xdr.SorobanAuthorizationEntry {
  const fn = new xdr.InvokeContractArgs({ contractAddress: new Address(c.contract).toScAddress(), functionName: c.method, args: c.args });
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(fn), subInvocations: [] }),
  });
}

const operation = (c: ForcedCall): xdr.Operation =>
  Operation.invokeHostFunction({ func: new Contract(c.contract).call(c.method, ...c.args).body().invokeHostFunctionOp().hostFunction(), auth: c.callerAuth ? [sourceAuth(c)] : [] });

// ---------------------------------------------------------------- the twin's resources

/** The Soroban data of a valid call, from its simulation. Nothing is sent. */
export async function simulateTwin(source: string, c: ForcedCall, port: ForcedPort = forcedPort()): Promise<xdr.SorobanTransactionData> {
  const tx = new TransactionBuilder(await port.getAccount(source), { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase }).addOperation(operation(c)).setTimeout(60).build();
  const sim = await port.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`the valid ${c.method} whose resources an attack borrows does not simulate: ${sim.error.split("\n")[0]}`);
  return sim.transactionData.setResourceFee(sim.minResourceFee).build();
}

/** The Soroban data of a transaction already sent, from its envelope (base64). */
export function twinOf(envelope: string): xdr.SorobanTransactionData {
  const env = xdr.TransactionEnvelope.fromXDR(envelope, "base64");
  const v1 = env.switch().name === "envelopeTypeTxFeeBump" ? env.feeBump().tx().innerTx().v1() : env.v1();
  return v1.tx().ext().sorobanData();
}

/** The network's limit of instructions per transaction that the margin must not pass. */
const MAX_INSTRUCTIONS = 400_000_000;

/** The twin's resources with a margin, and `keys` added to what it may read. The twin is not changed. */
export function borrowResources(twin: xdr.SorobanTransactionData, keys: xdr.LedgerKey[] = []): xdr.SorobanTransactionData {
  const d = xdr.SorobanTransactionData.fromXDR(twin.toXDR());
  const r = d.resources();
  const fp = r.footprint();
  const seen = new Set([...fp.readOnly(), ...fp.readWrite()].map((k) => k.toXDR("base64")));
  const add: xdr.LedgerKey[] = [];
  for (const k of keys) {
    const id = k.toXDR("base64");
    if (seen.has(id)) continue;
    seen.add(id);
    add.push(k);
  }
  fp.readOnly([...fp.readOnly(), ...add]);
  r.instructions(Math.max(r.instructions(), Math.min(MAX_INSTRUCTIONS, Math.ceil(r.instructions() * 1.25) + 5_000_000)));
  const fee = (BigInt(d.resourceFee().toString()) * 3n) / 2n + 2_000_000n;
  const most = BigInt(MAX_TX_FEE) - 1_000_000n;
  d.resourceFee(xdr.Int64.fromString((fee > most ? most : fee).toString()));
  return d;
}

// ---------------------------------------------------------------- what the chain says

export interface ChainFailure {
  /** As the host writes it, "Error(Contract, #1)" or "Error(Auth, InvalidAction)"; null when the RPC gave no error event. */
  error: string | null;
  /** The code, only when this very contract raised it. */
  contractCode: number | null;
  /** The diagnostic events (base64 XDR) that say so. */
  events: string[];
}

/** The failure of a transaction from its diagnostic events, as getTransaction returns them. */
export function chainFailure(diagnosticEvents: readonly string[], contract: string): ChainFailure {
  const out: ChainFailure = { error: null, contractCode: null, events: [] };
  for (const b of diagnosticEvents) {
    let ev: xdr.ContractEvent;
    let topics: xdr.ScVal[];
    try {
      ev = xdr.DiagnosticEvent.fromXDR(b, "base64").event();
      topics = ev.body().v0().topics();
    } catch {
      continue; // an event newer than the SDK
    }
    const [name, err] = topics;
    if (ev.type().name !== "diagnostic" || name?.switch().name !== "scvSymbol" || err?.switch().name !== "scvError") continue;
    const kind = name.sym().toString();
    if (kind !== "error" && kind !== "host_fn_failed") continue;
    out.events.push(b);
    const e = err.error();
    const type = e.switch().name.replace(/^sce/, "");
    if (type === "Contract") {
      const code = e.contractCode();
      out.error = `Error(Contract, #${code})`;
      const id = ev.contractId();
      if (kind === "error" && id !== null && Address.contract(id as unknown as Buffer).toString() === contract) out.contractCode = code;
    } else {
      out.error = `Error(${type}, ${e.code().name.replace(/^scec/, "")})`;
      out.contractCode = null;
    }
  }
  return out;
}

/** The result of a transaction in words, "txFailed: invokeHostFunctionTrapped" for a contract error. */
export function resultName(resultXdr: string): string {
  const res = xdr.TransactionResult.fromXDR(resultXdr, "base64").result();
  const outer = res.switch().name;
  try {
    return `${outer}: ${(res.results()[0]!.tr().value() as { switch(): { name: string } }).switch().name}`;
  } catch {
    return outer;
  }
}

export interface ForcedFailure {
  hash: string;
  ledger: number;
  /** Unix time of the ledger. */
  at: number;
  envelope: string;
  resultXdr: string;
  result: string;
  chain: ChainFailure;
  /** What simulating the same call, authorization enforced, returned just before it was sent. */
  simulation: { error: string; contractCode: number | null };
}

export interface ForcedOptions {
  /** Keys only the attack reads, added to the twin's footprint. */
  reads?: xdr.LedgerKey[];
  baseMs?: number;
  pollMs?: number;
  timeoutMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const named = (code: number) => `${ERROR_NAMES[code] ?? "unknown"} (${code})`;
/** What the attacker offers for inclusion, besides the resource fee. */
const INCLUSION_FEE = "10000";
const ATTEMPTS = 6;

/** Simulates the call itself, authorization enforced, until the contract refuses it with `expected`; throws when it does not. */
async function refusedInSimulation(source: string, c: ForcedCall, expected: number, port: ForcedPort, baseMs: number): Promise<ForcedFailure["simulation"]> {
  let last = "";
  // A node one ledger behind the call that made this one invalid would still accept it: ask again.
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    if (attempt > 1) await sleep(backoffMs(attempt, 2 * baseMs));
    const tx = new TransactionBuilder(await port.getAccount(source), { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase }).addOperation(operation(c)).setTimeout(60).build();
    const sim = await port.simulateTransaction(tx, undefined, "enforce");
    if (!rpc.Api.isSimulationError(sim)) {
      last = "the call would not fail";
      continue;
    }
    const f = describeSimulationFailure(sim.error, sim.events ?? []);
    if (contractErrorCode(sim.error) === expected) return { error: f.error, contractCode: expected };
    last = `expected ${named(expected)}, the simulation says ${f.contractCode === null ? f.line : `${f.error}, ${named(f.contractCode)}`}`;
  }
  throw new Error(`${c.method}: not sent: ${last}`);
}

/**
 * Sends `c` from `attacker` although the contract refuses it, and returns the
 * failed transaction. Throws, before sending, unless the contract refuses the
 * call with `expected` in simulation; throws after it when the transaction
 * succeeded or failed for any other reason.
 */
export async function forceFailure(attacker: Keypair, c: ForcedCall, twin: xdr.SorobanTransactionData, expected: number, port: ForcedPort = forcedPort(), o: ForcedOptions = {}): Promise<ForcedFailure> {
  const baseMs = o.baseMs ?? 1000;
  const source = attacker.publicKey();
  const simulation = await refusedInSimulation(source, c, expected, port, baseMs);
  const data = borrowResources(twin, o.reads);
  const build = async (): Promise<Transaction> => {
    const tx = new TransactionBuilder(await port.getAccount(source), { fee: INCLUSION_FEE, networkPassphrase: TESTNET.passphrase }).addOperation(operation(c)).setSorobanData(data).setTimeout(180).build();
    tx.sign(attacker);
    return tx;
  };
  let tx = await build();
  let last = "";
  let sent = false;
  for (let attempt = 1; attempt <= ATTEMPTS && !sent; attempt += 1) {
    if (attempt > 1) await sleep(backoffMs(attempt, baseMs));
    let r: rpc.Api.SendTransactionResponse;
    try {
      r = await port.sendTransaction(tx);
    } catch (err) {
      last = errorMessage(err); // it may have arrived: the same transaction goes again, never a second one
      continue;
    }
    if (r.status === "PENDING" || r.status === "DUPLICATE") sent = true;
    else if (r.status === "TRY_AGAIN_LATER") last = "TRY_AGAIN_LATER";
    else {
      last = r.errorResult?.result().switch().name ?? "unknown";
      if (last !== "txBadSeq" && last !== "txTooLate" && last !== "txInsufficientFee") throw new Error(`${c.method}: the network did not take the transaction (${last})`);
      tx = await build();
    }
  }
  if (!sent) throw new Error(`${c.method}: not sent after ${ATTEMPTS} attempts (${last})`);

  const hash = tx.hash().toString("hex");
  const until = Date.now() + (o.timeoutMs ?? 200_000);
  type Answer = { status: string; ledger: number; createdAt: string; envelopeXdr: string; resultXdr: string; diagnosticEventsXdr?: string[] };
  let a: Answer;
  for (;;) {
    a = (await port.raw("getTransaction", { hash })) as Answer;
    if (a.status !== "NOT_FOUND") break;
    if (Date.now() > until) throw new Error(`${c.method}: transaction ${hash} is in no ledger`);
    await sleep(o.pollMs ?? 1500);
  }
  if (a.status !== "FAILED") throw new Error(`${c.method}: transaction ${hash} SUCCEEDED: the contract accepted a call it should refuse`);
  const result = resultName(a.resultXdr);
  if (result !== "txFailed: invokeHostFunctionTrapped") throw new Error(`${c.method}: transaction ${hash} failed with ${result}, which is not a refusal by the contract`);
  const chain = chainFailure(a.diagnosticEventsXdr ?? [], c.contract);
  if (chain.error !== null && chain.contractCode !== expected) {
    const why = chain.contractCode === null ? `${chain.error}: the host, not the contract` : named(chain.contractCode);
    throw new Error(`${c.method}: transaction ${hash} failed with ${why}; expected ${named(expected)}`);
  }
  return { hash, ledger: a.ledger, at: Number(a.createdAt), envelope: a.envelopeXdr, resultXdr: a.resultXdr, result, chain, simulation };
}

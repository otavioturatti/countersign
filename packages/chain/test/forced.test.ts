/**
 * Transactions sent on purpose although the contract refuses them
 * (src/forced.ts): how the resources of a valid call are borrowed, what the
 * hand-written authorization covers, that nothing is sent unless the contract
 * itself refuses the call, and that a code read from the chain is never
 * confused with the host's own errors.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { Account, Address, Contract, Keypair, SorobanDataBuilder, TransactionBuilder, xdr, type Transaction } from "@stellar/stellar-sdk";

import { TESTNET, addrVal, borrowResources, chainFailure, forceFailure, sourceAuth, twinOf, u32Val, warrantDataKey, type ForcedPort } from "../src/index.js";

const CONTRACT = "CDIHT3EWGS3M2MQBHK4P2DOPKQBUTIB3Q4TYN5QMJPPEELPBTWX3OMVQ";
const attacker = Keypair.random();
const call = { contract: CONTRACT, method: "approve", args: [u32Val(1), addrVal(attacker.publicKey())], callerAuth: true };

const contractError = (n: number) => xdr.ScVal.scvError(xdr.ScError.sceContract(n));
const authError = () => xdr.ScVal.scvError(xdr.ScError.sceAuth(xdr.ScErrorCode.scecInvalidAction()));

function diagnostic(topics: xdr.ScVal[], contract: string | null = CONTRACT): string {
  const body = new xdr.ContractEventBody(0, new xdr.ContractEventV0({ topics, data: xdr.ScVal.scvVoid() }));
  const event = new xdr.ContractEvent({
    ext: new xdr.ExtensionPoint(0),
    contractId: contract === null ? null : (new Address(contract).toBuffer() as unknown as xdr.Hash),
    type: xdr.ContractEventType.diagnostic(),
    body,
  });
  return new xdr.DiagnosticEvent({ inSuccessfulContractCall: false, event }).toXDR("base64");
}
const refusedWith = (err: xdr.ScVal, contract = CONTRACT) => [
  diagnostic([xdr.ScVal.scvSymbol("fn_call"), xdr.ScVal.scvBytes(new Address(CONTRACT).toBuffer()), xdr.ScVal.scvSymbol("approve")], null),
  diagnostic([xdr.ScVal.scvSymbol("error"), err], contract),
  diagnostic([xdr.ScVal.scvSymbol("host_fn_failed"), err], null),
];

const failedResult = (inner: xdr.InvokeHostFunctionResult) =>
  new xdr.TransactionResult({
    feeCharged: xdr.Int64.fromString("100"),
    result: xdr.TransactionResultResult.txFailed([xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(inner))]),
    ext: new xdr.TransactionResultExt(0),
  }).toXDR("base64");
const trapped = failedResult(xdr.InvokeHostFunctionResult.invokeHostFunctionTrapped());
const overBudget = failedResult(xdr.InvokeHostFunctionResult.invokeHostFunctionResourceLimitExceeded());

const inFootprint = warrantDataKey(CONTRACT, "Warrant", u32Val(1));
const twinData = () => new SorobanDataBuilder().setFootprint([new Contract(CONTRACT).getFootprint()], [inFootprint]).setResources(10_000_000, 500, 1000).setResourceFee("90000").build();

interface FakeOptions {
  simulation?: (n: number) => string | null;
  send?: (n: number) => { status: string; code?: string } | Error;
  raw?: Record<string, unknown>;
}
function port(o: FakeOptions = {}) {
  const p = {
    sent: [] as Transaction[],
    simulated: 0,
    modes: [] as unknown[],
    accounts: 0,
    getAccount: async (a: string) => new Account(a, String(++p.accounts)),
    simulateTransaction: async (_tx: Transaction, _leeway?: unknown, mode?: unknown) => {
      p.simulated += 1;
      p.modes.push(mode);
      const error = o.simulation ? o.simulation(p.simulated) : "HostError: Error(Contract, #1)\n\nEvent log";
      if (error !== null) return { _parsed: true, id: "1", latestLedger: 1, error, events: [] };
      return { _parsed: true, id: "1", latestLedger: 1, events: [], minResourceFee: "90000", transactionData: new SorobanDataBuilder(twinData()), result: { auth: [], retval: xdr.ScVal.scvVoid() } };
    },
    sendTransaction: async (tx: Transaction) => {
      p.sent.push(tx);
      const r = o.send ? o.send(p.sent.length) : { status: "PENDING" };
      if (r instanceof Error) throw r;
      const errorResult = "code" in r ? { result: () => ({ switch: () => ({ name: r.code }) }) } : undefined;
      return { status: r.status, hash: tx.hash().toString("hex"), errorResult };
    },
    raw: async (method: string, params?: Record<string, unknown>) => {
      assert.equal(method, "getTransaction");
      const tx = p.sent.at(-1)!;
      assert.equal(params!.hash, tx.hash().toString("hex"));
      return { status: "FAILED", ledger: 77, createdAt: "1798386360", envelopeXdr: tx.toEnvelope().toXDR("base64"), resultXdr: trapped, diagnosticEventsXdr: refusedWith(contractError(1)), ...o.raw };
    },
  };
  return p;
}
const asPort = (p: ReturnType<typeof port>) => p as unknown as ForcedPort;
const fast = { baseMs: 0, pollMs: 0 };

test("forced: the caller's authorization entry covers the attack's own call, with source-account credentials", () => {
  const e = sourceAuth(call);
  assert.equal(e.credentials().switch().name, "sorobanCredentialsSourceAccount");
  const f = e.rootInvocation().function().contractFn();
  assert.equal(Address.fromScAddress(f.contractAddress()).toString(), CONTRACT);
  assert.equal(f.functionName().toString(), "approve");
  assert.deepEqual(f.args().map((a) => a.toXDR("base64")), call.args.map((a) => a.toXDR("base64")));
  assert.equal(e.rootInvocation().subInvocations().length, 0);
});

test("forced: borrowed resources get a margin and the keys the attack reads, without repeating one already there", () => {
  const extra = warrantDataKey(CONTRACT, "Authority", addrVal(attacker.publicKey()));
  const twin = twinData();
  const before = twin.toXDR("base64");
  const d = borrowResources(twin, [extra, inFootprint, extra]);
  const fp = d.resources().footprint();
  assert.deepEqual(fp.readOnly().map((k) => k.toXDR("base64")), [new Contract(CONTRACT).getFootprint().toXDR("base64"), extra.toXDR("base64")]);
  assert.equal(fp.readWrite().length, 1);
  assert.ok(d.resources().instructions() > 10_000_000);
  assert.ok(BigInt(d.resourceFee().toString()) > 90_000n);
  assert.equal(twin.toXDR("base64"), before, "the valid call's own data is left as it was");
});

test("forced: a call already recorded gives its own resources, from its envelope", () => {
  const op = new Contract(CONTRACT).call("approve", ...call.args);
  const tx = new TransactionBuilder(new Account(attacker.publicKey(), "1"), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(op).setSorobanData(twinData()).setTimeout(0).build();
  assert.equal(twinOf(tx.toEnvelope().toXDR("base64")).toXDR("base64"), twinData().toXDR("base64"));
});

test("forced: a refused call is signed by the attacker, sent as it is, and its code read from the chain and from the simulation", async () => {
  const p = port();
  const r = await forceFailure(attacker, call, twinData(), 1, asPort(p), fast);
  assert.equal(p.sent.length, 1);
  const tx = p.sent[0]!;
  assert.equal(tx.source, attacker.publicKey());
  assert.ok(attacker.verify(tx.hash(), tx.signatures[0]!.signature()));
  const op = tx.operations[0] as unknown as { auth: xdr.SorobanAuthorizationEntry[] };
  assert.equal(op.auth.length, 1);
  const data = tx.toEnvelope().v1().tx().ext().sorobanData();
  assert.ok(BigInt(tx.fee) > BigInt(data.resourceFee().toString()), "the fee pays the resource fee and the inclusion fee");
  assert.equal(r.hash, tx.hash().toString("hex"));
  assert.equal(r.ledger, 77);
  assert.equal(r.result, "txFailed: invokeHostFunctionTrapped");
  assert.equal(r.chain.contractCode, 1);
  assert.equal(r.simulation.contractCode, 1);
  assert.deepEqual(p.modes, ["enforce"], "authorization is checked by the simulation too");
});

test("forced: a call that takes no caller signature carries no authorization entry", async () => {
  const p = port();
  await forceFailure(attacker, { ...call, callerAuth: false }, twinData(), 1, asPort(p), fast);
  assert.equal((p.sent[0]!.operations[0] as unknown as { auth: unknown[] }).auth.length, 0);
});

test("forced: a call the contract would accept, or refuse for another reason, is never sent", async () => {
  const accepted = port({ simulation: () => null });
  await assert.rejects(forceFailure(attacker, call, twinData(), 1, asPort(accepted), fast), /would not fail/);
  assert.equal(accepted.sent.length, 0);
  const other = port({ simulation: () => "HostError: Error(Contract, #22)" });
  await assert.rejects(forceFailure(attacker, call, twinData(), 1, asPort(other), fast), /expected NotGuardian \(1\).*Suspended|expected NotGuardian \(1\).*#22/);
  assert.equal(other.sent.length, 0);
});

test("forced: an RPC node one ledger behind is asked again before anything is sent", async () => {
  const p = port({ simulation: (n) => (n === 1 ? null : "HostError: Error(Contract, #1)") });
  await forceFailure(attacker, call, twinData(), 1, asPort(p), fast);
  assert.equal(p.simulated, 2);
  assert.equal(p.sent.length, 1);
});

test("forced: a lost answer and TRY_AGAIN_LATER resend the same transaction; a stale sequence number builds a new one", async () => {
  const p = port({ send: (n) => (n === 1 ? new Error("fetch failed") : n === 2 ? { status: "TRY_AGAIN_LATER" } : { status: "DUPLICATE" }) });
  await forceFailure(attacker, call, twinData(), 1, asPort(p), fast);
  assert.equal(new Set(p.sent.map((t) => t.hash().toString("hex"))).size, 1);
  const q = port({ send: (n) => (n === 1 ? { status: "ERROR", code: "txBadSeq" } : { status: "PENDING" }) });
  await forceFailure(attacker, call, twinData(), 1, asPort(q), fast);
  assert.equal(new Set(q.sent.map((t) => t.hash().toString("hex"))).size, 2);
  const refused = port({ send: () => ({ status: "ERROR", code: "txSorobanInvalid" }) });
  await assert.rejects(forceFailure(attacker, call, twinData(), 1, asPort(refused), fast), /txSorobanInvalid/);
  assert.equal(refused.sent.length, 1);
});

test("forced: a success on chain, a footprint or authorization trap, or a spent budget is an error, not a refusal by the contract", async () => {
  const run = (raw: Record<string, unknown>) => forceFailure(attacker, call, twinData(), 1, asPort(port({ raw })), fast);
  await assert.rejects(run({ status: "SUCCESS" }), /SUCCEEDED/);
  await assert.rejects(run({ diagnosticEventsXdr: refusedWith(authError()) }), /the host, not the contract/);
  await assert.rejects(run({ diagnosticEventsXdr: refusedWith(contractError(9)) }), /NotApprover/);
  await assert.rejects(run({ resultXdr: overBudget, diagnosticEventsXdr: [] }), /invokeHostFunctionResourceLimitExceeded/);
});

test("forced: without diagnostics from the RPC the chain's code is null, and the simulation's is not put in its place", async () => {
  const r = await forceFailure(attacker, call, twinData(), 1, asPort(port({ raw: { diagnosticEventsXdr: undefined } })), fast);
  assert.equal(r.chain.contractCode, null);
  assert.deepEqual(r.chain.events, []);
  assert.equal(r.simulation.contractCode, 1);
});

test("forced: the chain's failure is read from the error events only, and an error of another contract is not ours", () => {
  const f = chainFailure(refusedWith(contractError(29)), CONTRACT);
  assert.deepEqual([f.error, f.contractCode, f.events.length], ["Error(Contract, #29)", 29, 2]);
  assert.equal(chainFailure(refusedWith(authError()), CONTRACT).contractCode, null);
  assert.equal(chainFailure(refusedWith(authError()), CONTRACT).error, "Error(Auth, InvalidAction)");
  const other = Address.contract(Buffer.alloc(32, 7)).toString();
  assert.equal(chainFailure(refusedWith(contractError(29), other), CONTRACT).contractCode, null);
  assert.equal(chainFailure([], CONTRACT).error, null);
});


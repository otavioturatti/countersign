/**
 * What our transactions offer for a place in a ledger (src/fee.ts). Found on
 * testnet on Dec 28, 2026: with the ledgers full, transactions that offered
 * the network's minimum of 100 stroops were never included.
 */

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { Account, Contract, Keypair, Operation, SorobanDataBuilder, Transaction, TransactionBuilder, rpc } from "@stellar/stellar-sdk";

import { DEFAULT_INCLUSION_FEE, HandoffSigner, MAX_TX_FEE, TESTNET, TxNotIncludedError, forceFailure, inclusionFee, offering, orNotIncluded, submitClassic, submitOp, waitForTx, type ForcedPort, type SentTx, type TxPort } from "../src/index.js";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const kp = Keypair.random();
const CONTRACT = "CDIHT3EWGS3M2MQBHK4P2DOPKQBUTIB3Q4TYN5QMJPPEELPBTWX3OMVQ";
const op = new Contract(CONTRACT).call("post_dkg");
const OFFER = String(DEFAULT_INCLUSION_FEE);

/** Runs `f` with WARRANT_INCLUSION_FEE set to `value`, and puts back what was there. */
async function withOffer<T>(value: string | undefined, f: () => T | Promise<T>): Promise<T> {
  const before = process.env.WARRANT_INCLUSION_FEE;
  const put = (v: string | undefined) => (v === undefined ? delete process.env.WARRANT_INCLUSION_FEE : (process.env.WARRANT_INCLUSION_FEE = v));
  put(value);
  try {
    return await f();
  } finally {
    put(before);
  }
}

/** A port that keeps the transaction it is given to send, and stops there. */
function keeping(): TxPort & { fee?: string } {
  const p: TxPort & { fee?: string } = {
    getAccount: async (a) => new Account(a, "1"),
    prepareTransaction: async (tx) => tx,
    sendTransaction: async (tx) => {
      p.fee = tx.fee;
      return { status: "ERROR", hash: "h" } as rpc.Api.SendTransactionResponse;
    },
    getTransaction: async () => ({ status: rpc.Api.GetTransactionStatus.NOT_FOUND }) as rpc.Api.GetTransactionResponse,
  };
  return p;
}

test("the offer is 0.01 XLM per operation, or WARRANT_INCLUSION_FEE; what is not a sensible number of stroops stops the command", () => {
  assert.equal(inclusionFee({}), "100000");
  assert.equal(inclusionFee({ WARRANT_INCLUSION_FEE: " 5000 " }), "5000");
  assert.equal(inclusionFee({ WARRANT_INCLUSION_FEE: "" }), "100000");
  for (const bad of ["99", "0", "-1", "1e6", "0.01", "lots", "10000001"]) assert.throws(() => inclusionFee({ WARRANT_INCLUSION_FEE: bad }), /^Error: WARRANT_INCLUSION_FEE must be a whole number of stroops from 100 to 10000000 \(got "/, bad);
  assert.ok(100 * Number(inclusionFee({ WARRANT_INCLUSION_FEE: "10000000" })) <= MAX_TX_FEE, "the highest offer fits a transaction of 100 operations");
});

test("a contract call, a classic transaction and a hand-off all offer it", async () => {
  await withOffer(undefined, async () => {
    const call = keeping();
    await assert.rejects(submitOp(kp, op, "post_dkg", call, 0), /refused/);
    assert.equal(call.fee, OFFER);
    const classic = keeping();
    await assert.rejects(submitClassic(kp, [Operation.bumpSequence({ bumpTo: "9" }), Operation.bumpSequence({ bumpTo: "10" })], "two operations", classic, 0), /refused/);
    assert.equal(classic.fee, String(2 * DEFAULT_INCLUSION_FEE));
    let handed: string | undefined;
    const joint = new HandoffSigner(kp.publicKey(), [kp], 600, async (tx) => ((handed = tx.fee), {} as SentTx), keeping());
    await joint.handOff(op, "approve");
    assert.equal(handed, OFFER);
  });
  await withOffer("7000", async () => {
    const call = keeping();
    await assert.rejects(submitOp(kp, op, "post_dkg", call, 0), /refused/);
    assert.equal(call.fee, "7000");
  });
});

test("a call sent although the contract refuses it offers it too", async () => {
  const data = new SorobanDataBuilder().setResourceFee(5000).build();
  let fee: string | undefined;
  const port = {
    getAccount: async (a: string) => new Account(a, "1"),
    simulateTransaction: async () => ({ error: "HostError: Error(Contract, #2)", events: [], latestLedger: 1 }),
    sendTransaction: async (tx: Transaction) => ((fee = tx.fee), { status: "ERROR", hash: "h" }),
  } as unknown as ForcedPort;
  await withOffer(undefined, () => assert.rejects(forceFailure(kp, { contract: CONTRACT, method: "post_dkg", args: [] } as unknown as Parameters<typeof forceFailure>[1], data, 2, port, { baseMs: 0 }), /did not take/));
  assert.ok(Number(fee) >= DEFAULT_INCLUSION_FEE + 5000, `${fee}`);
});

/** What the confidential-token SDK gives its signer: a call that offers 100 stroops, resources included. */
const fromSdk = (resourceFee: number, offer = 100) =>
  new TransactionBuilder(new Account(kp.publicKey(), "1"), { fee: String(offer), networkPassphrase: TESTNET.passphrase })
    .addOperation(op)
    .setSorobanData(new SorobanDataBuilder().setResourceFee(resourceFee).build())
    .setTimeout(0)
    .build();
const signer = {
  publicKey: kp.publicKey(),
  sign: async (text: string) => {
    const tx = TransactionBuilder.fromXDR(text, TESTNET.passphrase);
    tx.sign(kp);
    return tx.toXDR();
  },
};

test("the confidential-token SDK's transactions get our offer before they are signed, and nothing else changes", async () => {
  await withOffer(undefined, async () => {
    const before = fromSdk(4_000_000);
    const after = TransactionBuilder.fromXDR(await offering(signer, TESTNET.passphrase).sign(before.toXDR()), TESTNET.passphrase) as Transaction;
    assert.equal(after.fee, String(4_000_000 + DEFAULT_INCLUSION_FEE));
    assert.ok(kp.verify(after.hash(), after.signatures[0]!.signature()), "signed with the new fee");
    const env = after.toEnvelope();
    env.v1().tx().fee(Number(before.fee));
    assert.equal(new Transaction(env, TESTNET.passphrase).hash().toString("hex"), before.hash().toString("hex"));
    // An offer already made, and a fee that would not fit its 32 bits, stay.
    for (const tx of [fromSdk(4_000_000, 2000), fromSdk(MAX_TX_FEE - 200)]) {
      assert.equal((TransactionBuilder.fromXDR(await offering(signer, TESTNET.passphrase).sign(tx.toXDR()), TESTNET.passphrase) as Transaction).fee, tx.fee);
    }
  });
});

test("a transaction no ledger took says the network may be full, and what to do", async () => {
  const what = /the network may be full\. Run the same command again; if it goes on, offer more for a place in the ledger with WARRANT_INCLUSION_FEE \(in stroops, now 100000\)$/;
  await withOffer(undefined, async () => {
    await assert.rejects(waitForTx("ab12", keeping(), -1), (e: Error) => /^transaction ab12 not confirmed after/.test(e.message) && what.test(e.message));
    await assert.rejects(orNotIncluded(Promise.reject(new Error("deposit confirmation timed out (tx ab12)"))), (e: Error) => e.message.startsWith("deposit confirmation timed out (tx ab12): ") && what.test(e.message));
    await assert.rejects(orNotIncluded(Promise.reject(new Error("no such account"))), /^Error: no such account$/);
  });
});

/** A port whose transactions never enter a ledger until the `takes`-th, with ledgers closing `closes` seconds from now. */
function full(takes: number, closes: number) {
  const sent: (Transaction | { hash(): Buffer })[] = [];
  const port = {
    getAccount: async (a: string) => new Account(a, String(sent.length + 1)),
    prepareTransaction: async (tx: Transaction) => tx,
    sendTransaction: async (tx: Transaction) => (sent.push(tx), { status: "PENDING", hash: `h${sent.length}` }),
    getTransaction: async (hash: string) =>
      hash === `h${takes}`
        ? { status: "SUCCESS", ledger: 9, resultXdr: { feeCharged: () => 1 }, envelopeXdr: (sent.at(-1) as Transaction).toEnvelope(), returnValue: undefined }
        : { status: "NOT_FOUND", latestLedgerCloseTime: String(Math.floor(Date.now() / 1000) + closes) },
  } as unknown as TxPort;
  return { port, sent };
}

test("a transaction that expired outside every ledger is sent again one time, with a new sequence number", async () => {
  for (const send of [(p: TxPort) => submitOp(kp, op, "post_dkg", p, 0), (p: TxPort) => submitClassic(kp, [Operation.bumpSequence({ bumpTo: "9" })], "bump", p, 0)]) {
    const once = full(2, 125);
    assert.equal((await send(once.port)).ledger, 9);
    assert.deepEqual(once.sent.map((t) => (t as Transaction).sequence), ["2", "3"], "each from the account as it was then");
    const never = full(99, 125);
    await assert.rejects(send(never.port), (e: unknown) => e instanceof TxNotIncludedError && e.expired && /the network may be full/.test(e.message));
    assert.equal(never.sent.length, 2, "one more, not five");
  }
});

test("before its time bound passed on the ledger a transaction may still enter: the error does not call it expired", async () => {
  const { port } = full(99, 60);
  const bound = Math.floor(Date.now() / 1000) + 120;
  await assert.rejects(waitForTx("h1", port, -30_001, bound), (e: unknown) => e instanceof TxNotIncludedError && !e.expired);
  // One answer past the bound is not enough.
  let asked = 0;
  const flicker = { getTransaction: async () => ({ status: "NOT_FOUND", latestLedgerCloseTime: String(bound + ((asked += 1) === 1 ? 5 : -5)) }) } as unknown as TxPort;
  await assert.rejects(waitForTx("h1", flicker, -29_000, bound), (e: unknown) => e instanceof TxNotIncludedError && !e.expired);
  assert.equal(asked, 2);
});

test("the network's minimum is offered only by transactions that are simulated and never sent", () => {
  const files = ["packages", "examples"].flatMap((d) => (readdirSync(join(ROOT, d), { recursive: true }) as string[]).map((f) => join(d, f).replaceAll("\\", "/"))).filter((f) => /\/src\/.*\.ts$/.test(f) && !f.includes("node_modules"));
  const found = Object.fromEntries(files.map((f) => [f, (readFileSync(join(ROOT, f), "utf8").match(/fee: (BASE_FEE|"\d+")/g) ?? []).length] as const).filter(([, n]) => n > 0));
  assert.deepEqual(found, {
    "packages/chain/src/forced.ts": 2,
    "packages/chain/src/simulate.ts": 1,
    "packages/chain/src/tx.ts": 1,
    "packages/tools/src/check-mainnet.ts": 1,
    "packages/tools/src/costs-cli.ts": 2,
    "examples/gate/src/net.ts": 1,
  });
});

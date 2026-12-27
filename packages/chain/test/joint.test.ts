/**
 * Joint accounts (src/joint.ts): one account id whose transactions several
 * keys sign, its configuration on the ledger, and the once-signed transaction
 * that travels to the second machine. The RPC port is a fake one.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { Account, Contract, FeeBumpTransaction, Keypair, Operation, SorobanDataBuilder, Transaction, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";

import {
  HandoffSigner,
  JointSigner,
  RefusedError,
  TESTNET,
  WarrantClient,
  actsAlone,
  addSignature,
  cosignFileText,
  describeCall,
  jointOps,
  makeJoint,
  parseCosignFile,
  readAccountSigners,
  sendOnce,
  signedBy,
  submitClassic,
  submitCosigned,
  submitOp,
  waitForCosigned,
  type AccountSigners,
  type TxPort,
} from "../src/index.js";

const CONTRACT = "CDIHT3EWGS3M2MQBHK4P2DOPKQBUTIB3Q4TYN5QMJPPEELPBTWX3OMVQ";
const op = new Contract(CONTRACT).call("approve", xdr.ScVal.scvU32(7), xdr.ScVal.scvBytes(Buffer.alloc(32, 0xab)));

const master = Keypair.random();
const [one, two, three] = [Keypair.random(), Keypair.random(), Keypair.random()] as [Keypair, Keypair, Keypair];
const account = master.publicKey();
const joint = () => new JointSigner(account, [one, two]);

/** What the ledger says of a 2-of-3 account whose master key has no weight. */
const ledger = (o: Partial<AccountSigners> = {}): AccountSigners => ({
  account,
  masterWeight: 0,
  thresholds: { low: 2, medium: 2, high: 2 },
  signers: [one, two, three].map((k) => ({ key: k.publicKey(), type: "ed25519", weight: 1 })),
  ...o,
});

const REFUSED = new xdr.TransactionResult({ feeCharged: xdr.Int64.fromString("0"), result: xdr.TransactionResultResult.txBadAuth(), ext: new xdr.TransactionResultExt(0) });

type Sent = Transaction | FeeBumpTransaction;
function port(o: { prepareError?: Error; refuse?: boolean; statuses?: string[]; notFound?: number } = {}) {
  let missing = o.notFound ?? 0;
  const p = {
    sent: [] as Sent[],
    accounts: [] as string[],
    getAccount: async (a: string) => {
      p.accounts.push(a);
      return new Account(a, "41");
    },
    prepareTransaction: async (tx: Transaction): Promise<Transaction> => {
      if (o.prepareError) throw o.prepareError;
      return tx;
    },
    simulateTransaction: async () =>
      ({
        _parsed: true,
        id: "1",
        latestLedger: 1,
        events: [],
        minResourceFee: "7484747821",
        transactionData: new SorobanDataBuilder().setResources(5, 0, 10).setResourceFee("7484747821"),
        result: { auth: [], retval: xdr.ScVal.scvVoid() },
      }) as unknown as rpc.Api.SimulateTransactionResponse,
    sendTransaction: async (tx: Sent) => {
      p.sent.push(tx);
      const status = o.refuse ? "ERROR" : (o.statuses?.shift() ?? "PENDING");
      return { status, hash: tx.hash().toString("hex"), ...(o.refuse ? { errorResult: REFUSED } : {}) } as rpc.Api.SendTransactionResponse;
    },
    getTransaction: async () => {
      if (missing > 0) {
        missing -= 1;
        return { status: rpc.Api.GetTransactionStatus.NOT_FOUND } as rpc.Api.GetTransactionResponse;
      }
      return { status: rpc.Api.GetTransactionStatus.SUCCESS, ledger: 9, resultXdr: { feeCharged: () => 1 }, envelopeXdr: p.sent.at(-1)?.toEnvelope() ?? onceSigned().toEnvelope() } as unknown as rpc.Api.GetTransactionResponse;
    },
  };
  return p satisfies TxPort & Record<string, unknown>;
}

function onceSigned(seconds = 3600): Transaction {
  const tx = new TransactionBuilder(new Account(account, "41"), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(seconds).build();
  tx.sign(one);
  return tx;
}
const signersOf = (tx: Sent) => [one, two, three, master].filter((k) => tx.signatures.some((s) => k.verify(tx.hash(), s.signature()))).map((k) => k.publicKey());

test("joint signer: stands for the account and refuses to sign as a single key", () => {
  const j = joint();
  assert.equal(j.publicKey(), account);
  assert.equal(j.canSign(), false);
  assert.throws(() => j.sign(Buffer.alloc(32)), /no secret key/);
  assert.throws(() => new JointSigner(account, []), /at least one key/);
  assert.throws(() => new JointSigner(account, [one, one]), /twice/);
});

test("joint signer: submitOp sends one transaction from the account with every key's signature", async () => {
  const p = port();
  await submitOp(joint(), op, "approve", p, 0);
  assert.deepEqual(p.accounts, [account]);
  const tx = p.sent[0] as Transaction;
  assert.equal(tx.source, account);
  assert.equal(tx.signatures.length, 2);
  assert.deepEqual(signersOf(tx), [one.publicKey(), two.publicKey()]);
});

test("joint signer: a fee bump carries both signatures inside and outside", async () => {
  const p = port({ prepareError: new Error("XDR Write Error: invalid u32 value") });
  await submitOp(joint(), op, "confirm_dkg", p, 0);
  const bump = p.sent[0] as FeeBumpTransaction;
  assert.ok(bump instanceof FeeBumpTransaction);
  assert.equal(bump.feeSource, account);
  assert.deepEqual(signersOf(bump), [one.publicKey(), two.publicKey()]);
  assert.deepEqual(signersOf(bump.innerTransaction), [one.publicKey(), two.publicKey()]);
});

test("joint signer: a classic transaction is signed by every key, and a plain Keypair still signs once", async () => {
  const p = port();
  await submitClassic(joint(), [Operation.bumpSequence({ bumpTo: "1" })], "bump", p, 0);
  await submitClassic(one, [Operation.bumpSequence({ bumpTo: "1" })], "bump", p, 0);
  assert.equal(p.sent[0]!.signatures.length, 2);
  assert.equal(p.sent[1]!.signatures.length, 1);
});

test("joint account: the setup adds each signer, and only then the weights and thresholds", async () => {
  const p = port();
  await makeJoint(master, { cosigners: [{ key: one.publicKey(), weight: 1 }, { key: two.publicKey(), weight: 1 }], masterWeight: 0, threshold: 2 }, p);
  const tx = p.sent[0] as Transaction;
  assert.deepEqual(signersOf(tx), [account]);
  const ops = tx.operations as Operation.SetOptions[];
  assert.deepEqual(ops.map((o) => (o.signer as { ed25519PublicKey?: string } | undefined)?.ed25519PublicKey), [one.publicKey(), two.publicKey(), undefined]);
  const last = ops[2]!;
  assert.deepEqual([last.masterWeight, last.lowThreshold, last.medThreshold, last.highThreshold], [0, 2, 2, 2]);
});

test("joint account: a setup that locks the account, or leaves one key enough, is refused", () => {
  const c = (k: Keypair, weight = 1) => ({ key: k.publicKey(), weight });
  assert.throws(() => jointOps(account, { cosigners: [c(one)], masterWeight: 0, threshold: 2 }), /nobody could ever sign/);
  assert.throws(() => jointOps(account, { cosigners: [c(one, 2), c(two)], masterWeight: 0, threshold: 2 }), /alone/);
  assert.throws(() => jointOps(account, { cosigners: [c(one), c(two)], masterWeight: 2, threshold: 2 }), /alone/);
  assert.throws(() => jointOps(account, { cosigners: [c(one), c(one)], masterWeight: 1, threshold: 2 }), /twice/);
  assert.throws(() => jointOps(account, { cosigners: [c(master), c(one)], masterWeight: 1, threshold: 2 }), /own key/);
  assert.throws(() => jointOps(account, { cosigners: [{ key: "GBAD", weight: 1 }, c(one)], masterWeight: 1, threshold: 2 }), /not an account key/);
});

test("joint account: signers and thresholds are read from the account's ledger entry", async () => {
  const entry = {
    thresholds: () => Buffer.from([0, 1, 2, 3]),
    signers: () => [
      new xdr.Signer({ key: xdr.SignerKey.signerKeyTypeEd25519(one.rawPublicKey()), weight: 1 }),
      new xdr.Signer({ key: xdr.SignerKey.signerKeyTypeHashX(Buffer.alloc(32, 1)), weight: 2 }),
    ],
  };
  const asked: xdr.LedgerKey[] = [];
  const read = await readAccountSigners(account, {
    getLedgerEntries: async (...k: xdr.LedgerKey[]) => {
      asked.push(...k);
      return { entries: [{ val: { account: () => entry } }] } as unknown as rpc.Api.GetLedgerEntriesResponse;
    },
  });
  assert.equal(asked[0]!.switch().name, "account");
  assert.deepEqual([read.masterWeight, read.thresholds], [0, { low: 1, medium: 2, high: 3 }]);
  assert.deepEqual(read.signers[0], { key: one.publicKey(), type: "ed25519", weight: 1 });
  assert.equal(read.signers[1]!.type, "hashX");
  await assert.rejects(readAccountSigners(account, { getLedgerEntries: async () => ({ entries: [] }) as unknown as rpc.Api.GetLedgerEntriesResponse }), /does not exist/);
});

test("joint account: who acts alone, by the medium or by the high threshold, the master key included", () => {
  assert.deepEqual(actsAlone(ledger()), []);
  assert.deepEqual(actsAlone(ledger({ masterWeight: 2 })), [account]);
  assert.deepEqual(actsAlone(ledger({ thresholds: { low: 2, medium: 2, high: 1 } })).length, 3, "a key that reaches the high threshold can rewrite the signers");
  assert.deepEqual(actsAlone(ledger({ thresholds: { low: 0, medium: 0, high: 0 } })).length, 3, "a key without weight signs nothing even at threshold 0");
});

test("hand-off: the first party's write goes to the hand-off once-signed, with a long time bound, and is never sent", async () => {
  const p = port();
  const seen: { tx: Transaction; method: string }[] = [];
  const s = new HandoffSigner(account, [one], 7200, async (tx, method) => {
    seen.push({ tx, method });
    return { hash: "h", ledger: 1, feeCharged: 0n, instructions: 0, envelope: tx.toEnvelope() };
  }, p);
  const r = await new WarrantClient(CONTRACT).approve(s, 7);
  assert.equal(r.hash, "h");
  assert.equal(p.sent.length, 0);
  assert.equal(seen[0]!.method, "approve");
  assert.deepEqual(signersOf(seen[0]!.tx), [one.publicKey()]);
  const left = Number(seen[0]!.tx.timeBounds!.maxTime) - Date.now() / 1000;
  assert.ok(left > 7100 && left <= 7201, `${left} s`);
});

test("hand-off: the file carries the transaction and the call is read from it, not from the note", () => {
  const tx = onceSigned();
  const text = cosignFileText(tx, "anything the sender claims");
  assert.doesNotMatch(text, /"S[A-Z2-7]{55}"/);
  const back = parseCosignFile(text);
  assert.equal(back.hash().toString("hex"), tx.hash().toString("hex"));
  const call = describeCall(back);
  assert.deepEqual([call.account, call.contract, call.method], [account, CONTRACT, "approve"]);
  assert.deepEqual(call.args, ["7", "ab".repeat(32)]);
  assert.throws(() => parseCosignFile("{}"), /not a co-signing file/);
  const pay = new TransactionBuilder(new Account(account, "1"), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(Operation.bumpSequence({ bumpTo: "9" })).setTimeout(60).build();
  assert.throws(() => describeCall(pay), /not one contract call/);
});

test("joint account: each weight and threshold out of its range is refused by name", () => {
  const plan = (o: Partial<Parameters<typeof jointOps>[1]> = {}) => () => jointOps(account, { cosigners: [one, two].map((k) => ({ key: k.publicKey(), weight: 1 })), masterWeight: 1, threshold: 2, ...o });
  plan()();
  const cosigners = (weight: number) => [{ key: one.publicKey(), weight }, { key: two.publicKey(), weight: 1 }];
  for (const o of [{ masterWeight: 0.5 }, { masterWeight: -1 }, { threshold: 256, cosigners: [one, two].map((k) => ({ key: k.publicKey(), weight: 200 })) }]) assert.throws(plan(o), /whole numbers from 0 to 255/);
  assert.throws(plan({ cosigners: cosigners(0) }), /at least 1/);
  assert.throws(plan({ threshold: 0 }), /at least 1/);
});

test("hand-off: a file of another kind, network or form, and a fee bump, are refused", () => {
  const tx = new TransactionBuilder(new Account(account, "5"), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(60).build();
  const good = JSON.parse(cosignFileText(tx, "x")) as Record<string, unknown>;
  parseCosignFile(JSON.stringify(good));
  for (const over of [{ kind: "x" }, { version: 9 }, { network: "public" }, { envelope: 5 }]) assert.throws(() => parseCosignFile(JSON.stringify({ ...good, ...over })), /not a co-signing file/, JSON.stringify(over));
  assert.throws(() => parseCosignFile("null"), /not a co-signing file/);
  const bump = TransactionBuilder.buildFeeBumpTransaction(one, "1000", tx, TESTNET.passphrase);
  assert.throws(() => parseCosignFile(JSON.stringify({ ...good, envelope: bump.toXDR() })), /not a fee bump/);
});

test("hand-off: a transaction with a second operation, another kind of call, or a call by another account, is not described but refused", () => {
  const build = (...ops: xdr.Operation[]) => {
    const b = new TransactionBuilder(new Account(account, "5"), { fee: "100", networkPassphrase: TESTNET.passphrase });
    for (const o of ops) b.addOperation(o);
    return b.setTimeout(60).build();
  };
  const by = (source: string) => Operation.invokeContractFunction({ contract: CONTRACT, function: "approve", args: [], source });
  assert.throws(() => describeCall(build(op, op)), /not one contract call/);
  assert.throws(() => describeCall(build(Operation.uploadContractWasm({ wasm: Buffer.alloc(8) }))), /not one contract call/);
  assert.throws(() => describeCall(build(by(one.publicKey()))), /another account/);
  assert.equal(describeCall(build(by(account))).method, "approve", "the account itself named as the source is the same call");
});

test("hand-off: the second signature completes the weight; a stranger, a repeat and a third are refused", () => {
  const tx = onceSigned();
  assert.deepEqual(signedBy(tx, ledger()).keys, [one.publicKey()]);
  assert.throws(() => addSignature(tx, Keypair.random(), ledger()), /not a signer/);
  assert.throws(() => addSignature(tx, one, ledger()), /already signed/);
  assert.equal(tx.signatures.length, 1, "a refused signature is not added");
  assert.deepEqual(addSignature(tx, two, ledger()), { have: 2, needed: 2, ready: true });
  assert.throws(() => addSignature(tx, three, ledger()), /enough signatures/);
});

test("hand-off: a file signed for another network, or by a removed signer, is refused before the second party signs", () => {
  const other = TransactionBuilder.fromXDR(onceSigned().toXDR(), "Some other network") as Transaction;
  other.signatures.length = 0;
  other.sign(one);
  assert.throws(() => addSignature(parseCosignFile(cosignFileText(other, "")), two, ledger()), /not by a current signer/);
  assert.throws(() => addSignature(onceSigned(), two, ledger({ signers: ledger().signers.slice(1) })), /not by a current signer/);
});

test("sending: the network's refusal is returned as it answered, and the same transaction is tried again only on TRY_AGAIN_LATER", async () => {
  const refused = await sendOnce(onceSigned(), port({ refuse: true }), 0);
  assert.equal(refused.accepted, false);
  assert.deepEqual([refused.status, refused.code], ["ERROR", "txBadAuth"]);
  assert.equal(xdr.TransactionResult.fromXDR(refused.errorResultXdr!, "base64").result().switch().name, "txBadAuth");
  const p = port({ statuses: ["TRY_AGAIN_LATER", "PENDING"] });
  assert.equal((await sendOnce(onceSigned(), p, 0)).accepted, true);
  assert.equal(p.sent.length, 2);
  await assert.rejects(submitCosigned(onceSigned(), "approve", port({ refuse: true, notFound: 1 }), 0), (e: unknown) => e instanceof RefusedError && e.code === "txBadAuth" && /approve/.test(e.message));
});

test("hand-off: the first party waits for the transaction by its hash, and says so when the time bound passes unsigned", async () => {
  const tx = onceSigned();
  assert.equal((await waitForCosigned(tx, port({ notFound: 2 }), 0)).ledger, 9);
  const late = onceSigned(1);
  (late as unknown as { _timeBounds: { maxTime: string } })._timeBounds.maxTime = "1000";
  await assert.rejects(waitForCosigned(late, port({ notFound: 99 }), 0), /nobody completed it/);
});

// Found on testnet on Dec 27, 2026: sending a completed file a second time, the RPC says TRY_AGAIN_LATER for as long as it is asked.
test("hand-off: a transaction already in a ledger is reported as done when its file is sent again", async () => {
  const again = port({ statuses: Array.from({ length: 6 }, () => "TRY_AGAIN_LATER") });
  assert.equal((await submitCosigned(onceSigned(), "approve", again, 0)).ledger, 9);
  const never = port({ statuses: Array.from({ length: 6 }, () => "TRY_AGAIN_LATER"), notFound: 99 });
  await assert.rejects(submitCosigned(onceSigned(), "approve", never, 0), /TRY_AGAIN_LATER/);
});

test("hand-off: a call whose fee needs a fee bump says that it cannot be handed off", async () => {
  const p = port({ prepareError: new Error("invalid u32 value 5000000000") });
  const s = new HandoffSigner(account, [one], 60, async () => assert.fail("nothing is handed off"), p as unknown as TxPort);
  await assert.rejects(new WarrantClient(CONTRACT).approve(s, 3), /needs a fee bump, which a hand-off cannot carry/);
});

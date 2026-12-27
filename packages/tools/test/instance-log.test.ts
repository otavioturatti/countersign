/**
 * The record of the reference instance's own transactions (src/instance-log.ts),
 * which npm run archive keeps because the RPC forgets them. The RPC is a fake.
 */

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { Account, Keypair, Operation, StrKey, TransactionBuilder, xdr, type Transaction } from "@stellar/stellar-sdk";
import { TESTNET } from "@warrant/chain";

import { target, type ArchiveRpc } from "../src/archive-cli.js";
import { REPO_ROOT } from "../src/infra.js";
import { instanceLogPath, loadInstanceLog, logInstanceOnce, parseInstanceLog } from "../src/instance-log.js";

const dir = mkdtempSync(join(tmpdir(), "warrant-instance-log-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 5));
const OTHER = StrKey.encodeContract(Buffer.alloc(32, 6));
const source = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9));
let seq = 1;
const call = (fn: string, contract = CONTRACT): Transaction =>
  new TransactionBuilder(new Account(source.publicKey(), String(seq++)), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(Operation.invokeContractFunction({ contract, function: fn, args: [] })).setTimeout(0).build();
const id = (t: Transaction) => t.hash().toString("hex");

interface OnChain { tx: Transaction; ledger: number; events: string[]; failed?: boolean; hidden?: boolean }

function rpcOf(chain: OnChain[], latest: number, oldest = 1): ArchiveRpc {
  const toid = (ledger: number, n: number) => `${(BigInt(ledger) << 32n) + BigInt(n)}-0000000000`;
  const events = chain.flatMap((c) => c.events.map((name, i) => ({ id: toid(c.ledger, i), ledger: c.ledger, txHash: id(c.tx), topic: [xdr.ScVal.scvSymbol(name)], value: xdr.ScVal.scvVoid() })));
  return {
    getHealth: async () => ({ oldestLedger: oldest, latestLedger: latest }),
    getEvents: async (req) => ({ events: events.filter((e) => e.ledger >= (req as { startLedger: number }).startLedger) as never, cursor: "" }),
    getTransaction: async (hash) => {
      const c = chain.find((x) => id(x.tx) === hash && !x.hidden);
      return c ? { status: c.failed ? "FAILED" : "SUCCESS", ledger: c.ledger, envelopeXdr: c.tx.toEnvelope() } : { status: "NOT_FOUND" };
    },
  };
}

test("instance record: each transaction once with its ledger, call and events; a failed one only when named; a second run appends", async () => {
  const out = join(dir, "a.json");
  const log: string[] = [];
  const open: OnChain = { tx: call("open_warrant"), ledger: 100, events: ["warrant_opened"] };
  const vote: OnChain = { tx: call("approve"), ledger: 101, events: ["warrant_vote", "warrant_approved"] };
  const failed: OnChain = { tx: call("deliver"), ledger: 102, events: [], failed: true };
  const run = (chain: OnChain[], latest: number, named: string[] = []) => logInstanceOnce({ server: rpcOf(chain, latest), contract: CONTRACT, out, from: 50, named, pauseMs: 0, log: (l) => log.push(l) });
  const a = await run([open, vote, failed], 110);
  assert.deepEqual(a.transactions, [
    { hash: id(open.tx), ledger: 100, outcome: "success", contract: CONTRACT, fn: "open_warrant", events: ["warrant_opened"] },
    { hash: id(vote.tx), ledger: 101, outcome: "success", contract: CONTRACT, fn: "approve", events: ["warrant_vote", "warrant_approved"] },
  ]);
  const later: OnChain = { tx: call("reveal_scope"), ledger: 120, events: ["scope_revealed"] };
  const b = await run([open, vote, failed, later], 130, [id(failed.tx)]);
  assert.deepEqual(b.transactions.map((t) => [t.ledger, t.fn, t.outcome]), [[100, "open_warrant", "success"], [101, "approve", "success"], [102, "deliver", "failed"], [120, "reveal_scope", "success"]]);
  assert.deepEqual([b.previousSha256, b.fromLedger, b.toLedger], [a.sha256, 50, 130]);
  assert.doesNotMatch(log.join("\n"), /WARNING/);
  assert.equal(parseInstanceLog(readFileSync(out, "utf8"), out).sha256, b.sha256);
});

test("instance record: a transaction the RPC did not return is kept without its call, reported, and asked again", async () => {
  const out = join(dir, "b.json");
  const log: string[] = [];
  const c: OnChain = { tx: call("approve"), ledger: 100, events: ["warrant_vote"], hidden: true };
  const run = (latest: number) => logInstanceOnce({ server: rpcOf([c], latest), contract: CONTRACT, out, pauseMs: 0, log: (l) => log.push(l) });
  const a = await run(110);
  assert.deepEqual([a.transactions[0]!.fn, a.stillMissing], [undefined, [id(c.tx)]]);
  assert.match(log.join("\n"), /WARNING: the RPC did not return 1 transaction/);
  c.hidden = false;
  const b = await run(120);
  assert.deepEqual([b.transactions[0]!.fn, b.transactions[0]!.events, b.stillMissing], ["approve", ["warrant_vote"], []]);
});

test("instance record: a named transaction of another contract, a changed file and another instance's file are refused", async () => {
  const foreign: OnChain = { tx: call("approve", OTHER), ledger: 100, events: [], failed: true };
  await assert.rejects(logInstanceOnce({ server: rpcOf([foreign], 110), contract: CONTRACT, out: join(dir, "c.json"), named: [id(foreign.tx)], pauseMs: 0, log: () => undefined }), /does not call/);
  const text = readFileSync(join(dir, "a.json"), "utf8");
  assert.throws(() => parseInstanceLog(text.replace('"failed"', '"success"'), "a.json"), /does not match its sha256/);
  const path = instanceLogPath(dir, OTHER);
  assert.equal(loadInstanceLog(dir, OTHER), null);
  mkdirSync(join(dir, "reference", "archive"), { recursive: true });
  writeFileSync(path, text);
  assert.throws(() => loadInstanceLog(dir, OTHER), /not of/);
});

test("archive target: the reference instance's transactions go with its token's events, and --tx is only for them", () => {
  const ref = JSON.parse(readFileSync(join(REPO_ROOT, "reference", "testnet.json"), "utf8")) as { contract: string; deployedLedger: number };
  const hash = "ab".repeat(32);
  assert.deepEqual(target(["--tx", hash], REPO_ROOT).instance, { contract: ref.contract, deployedLedger: ref.deployedLedger, named: [hash] });
  assert.equal(target(["--token", "CTOKEN"]).instance, undefined);
  assert.throws(() => target(["--token", "CTOKEN", "--tx", hash]), /--tx records a transaction of the reference instance/);
  assert.throws(() => target(["--tx", "abc"], REPO_ROOT), /--tx needs a transaction hash/);
});

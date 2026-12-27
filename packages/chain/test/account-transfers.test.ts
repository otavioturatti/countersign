/**
 * The confidential transfers of one account in a period, as the RPC shows
 * them (src/account-transfers.ts): the period turned into ledgers by their
 * close times, every page read, and what lies outside the RPC's window said
 * as "not known". No network: a fake RPC with one ledger every 5 seconds.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { Address, Keypair, StrKey, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { reachOf } from "@warrant/core";

import { readAccountTransfers, type AccountPorts } from "../src/index.js";

const TOKEN = StrKey.encodeContract(Buffer.alloc(32, 1));
const [ALICE, BOB, CAROL] = [1, 2, 3].map((n) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, n)).publicKey()) as [string, string, string];
const T0 = 1_800_000_000;
const closeOf = (ledger: number) => T0 + ledger * 5;

interface Fake {
  name?: string;
  ledger: number;
  from: string;
  to: string;
  spender?: string;
}
const addr = (a: string) => Address.fromString(a).toScVal();
const event = (e: Fake, i: number) => ({
  id: `${(BigInt(e.ledger) << 32n) | BigInt((i + 1) << 12)}-0000000000`,
  ledger: e.ledger,
  ledgerClosedAt: new Date(closeOf(e.ledger) * 1000).toISOString(),
  txHash: (i + 1).toString(16).padStart(64, "0"),
  topic: [xdr.ScVal.scvSymbol(e.name ?? "transfer"), ...(e.spender ? [addr(e.spender)] : []), addr(e.from), addr(e.to)],
  value: xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("r_e_point"), val: xdr.ScVal.scvBytes(Buffer.alloc(64, i + 1)) }), new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("sigma"), val: nativeToScVal(1n, { type: "u256" }) })]),
});

/** Pages of two events, each page scanning at most 50 ledgers, as the public RPC scans a bounded range. */
function rpc(list: Fake[], oldest = 1, latest = 1000, head = latest): AccountPorts & { pages: number } {
  const all = list.map(event);
  const ports = {
    pages: 0,
    pauseMs: 0,
    raw: async (method: string, params?: Record<string, unknown>) => {
      if (method === "getHealth") return { oldestLedger: oldest, latestLedger: latest };
      assert.equal(method, "getLedgers");
      const at = params!.startLedger as number;
      assert.ok(at >= oldest && at <= latest, `ledger ${at} asked outside the window`);
      return { ledgers: [{ sequence: at, ledgerCloseTime: String(closeOf(at)) }] };
    },
    events: async (req: { startLedger?: number; cursor?: string }) => {
      ports.pages += 1;
      const after = req.cursor ? BigInt(req.cursor.split("-")[0]!) : (BigInt(req.startLedger!) << 32n) - 1n;
      const start = Number((after + 1n) >> 32n);
      const end = Math.min(start + 50, head);
      const found = all.filter((e) => BigInt(e.id.split("-")[0]!) > after && e.ledger <= end).slice(0, 2);
      const cursor = found.length === 2 ? found[1]!.id : `${((BigInt(end) + 1n) << 32n) - 1n}-4294967295`;
      return { events: found as never, cursor, latestLedger: head };
    },
  };
  return ports;
}
const ask = (from: number, to: number) => ({ token: TOKEN, account: ALICE, from: closeOf(from), to: closeOf(to) });

test("account transfers: sent and received in the period, in chain order; other accounts, other events and other moments left out", async () => {
  const p = rpc([
    { ledger: 99, from: ALICE, to: BOB },
    { ledger: 100, from: ALICE, to: BOB },
    { ledger: 100, from: CAROL, to: BOB },
    { ledger: 101, name: "deposit", from: ALICE, to: ALICE },
    { ledger: 230, from: BOB, to: ALICE },
    { ledger: 299, from: ALICE, to: CAROL },
    { ledger: 300, from: ALICE, to: BOB },
  ]);
  const r = await readAccountTransfers(ask(100, 300), p);
  assert.deepEqual(r.transfers.map((t) => t.ledger), [100, 230, 299]);
  assert.equal(r.transfers[1]!.to, ALICE);
  assert.equal(r.transfers[0]!.rE, "02".repeat(64));
  assert.equal(r.transfers[0]!.closedAt, closeOf(100));
  assert.deepEqual([r.firstLedger, r.lastLedger, r.startKnown, r.endKnown], [100, 299, true, true]);
  assert.equal(reachOf(r), null);
  assert.ok(p.pages > 3, "read page after page, also through empty ones");
});

test("account transfers: a period that starts before the RPC's window says from which ledger on it can tell", async () => {
  const r = await readAccountTransfers(ask(100, 300), rpc([{ ledger: 250, from: ALICE, to: BOB }], 200));
  assert.equal(r.startKnown, false);
  assert.ok(r.firstLedger >= 200);
  assert.equal(r.transfers.length, 1);
  assert.match(reachOf(r)!.en, new RegExp(`cannot tell before ledger ${r.firstLedger}`));
  const gone = await readAccountTransfers(ask(100, 150), rpc([], 200));
  assert.equal(gone.startKnown, false);
  assert.ok(gone.lastLedger < gone.firstLedger, "none of the period is left");
});

test("account transfers: a period that has not ended is not known to its end", async () => {
  const r = await readAccountTransfers(ask(900, 2000), rpc([{ ledger: 950, from: ALICE, to: BOB }]));
  assert.deepEqual([r.startKnown, r.endKnown, r.lastLedger], [true, false, 1000]);
});

test("account transfers: an RPC node that stops before the last ledger leaves the end unknown", async () => {
  const r = await readAccountTransfers(ask(100, 900), rpc([{ ledger: 150, from: ALICE, to: BOB }], 1, 1000, 500));
  assert.equal(r.endKnown, false);
  assert.equal(r.lastLedger, 500);
});

test("account transfers: transfers a spender made with the account's allowance are listed apart", async () => {
  const r = await readAccountTransfers(ask(100, 300), rpc([{ name: "spender_transfer", ledger: 120, spender: CAROL, from: ALICE, to: BOB }, { name: "spender_transfer", ledger: 121, spender: ALICE, from: CAROL, to: BOB }]));
  assert.deepEqual(r.transfers, []);
  assert.deepEqual(r.bySpender, ["1".padStart(64, "0")]);
});

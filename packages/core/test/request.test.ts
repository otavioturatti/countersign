/**
 * A request by account and period (src/request.ts): its public statement, the
 * order text that carries it, the split into parts and the comparison with
 * what the network shows.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MAX_ITEMS,
  compareRequest,
  parseStatement,
  reachOf,
  renderStatement,
  splitRequest,
  statementIn,
  withStatement,
  type NamedTransfer,
  type RequestRead,
  type RequestStatement,
} from "../src/index.js";

const ALICE = `G${"A".repeat(55)}`;
const BOB = `G${"B".repeat(55)}`;
const CAROL = `G${"C".repeat(55)}`;
const h = (n: number) => n.toString(16).padStart(64, "0");
const T0 = 1_800_000_000;

const statement = (over: Partial<RequestStatement> = {}): RequestStatement => ({
  contract: `C${"A".repeat(55)}`,
  token: `C${"B".repeat(55)}`,
  account: ALICE,
  from: T0,
  to: T0 + 3600,
  firstLedger: 100,
  lastLedger: 200,
  wholePeriod: true,
  transfers: 9,
  parts: [h(0xa1), h(0xa2)],
  ...over,
});

/** Nine transfers of Alice, ledgers 101 to 109: the odd ones received from Bob. */
const seen = (n = 9): RequestRead["transfers"] =>
  Array.from({ length: n }, (_, i) => ({ txHash: h(i + 1), eventIndex: 0, ledger: 101 + i, closedAt: T0 + i, from: i % 2 ? BOB : ALICE, to: i % 2 ? ALICE : BOB, rE: "00" }));
const read = (over: Partial<RequestRead> = {}): RequestRead => ({ source: "rpc", firstLedger: 100, lastLedger: 200, startKnown: true, endKnown: true, transfers: seen(), bySpender: [], undecided: [], ...over });
const named = (r: RequestRead): NamedTransfer[] => r.transfers.map((t) => ({ txHash: t.txHash, eventIndex: 0, party: { from: t.from, to: t.to, ledger: t.ledger } }));
const parts = (all: NamedTransfer[]) => splitRequest(all).map((items) => items as NamedTransfer[] | null);

test("request: a statement is one canonical text, read back exactly; any other spelling of it is refused", () => {
  const s = statement();
  const text = renderStatement(s);
  assert.deepEqual(parseStatement(text), s);
  assert.match(text, new RegExp(`^account ${ALICE}$`, "m"));
  assert.match(text, /^from 2027-01-15T08:00:00Z$/m);
  for (const bad of [text.replace("transfers 9", "transfers 09"), text.replace("parts 2", "parts 3"), `${text}\n`, text.replace("part 2 ", "part 3 "), text.replace(ALICE, ALICE.toLowerCase()), text.replace(h(0xa1), h(0xa2))]) assert.throws(() => parseStatement(bad), /statement/, bad);
  assert.throws(() => renderStatement(statement({ from: T0, to: T0 })), /period/);
  assert.throws(() => renderStatement(statement({ parts: [h(0xa1)] })), /9 transfers/, "one part holds at most 8");
});

test("request: the statement travels at the end of the order text, once, and a damaged one is an error, never an ordinary order", () => {
  const s = statement();
  const text = withStatement("Example Court, order 7.\r\nSecond line.", s);
  assert.deepEqual(statementIn(text), { statement: s, text: renderStatement(s) });
  assert.equal(statementIn("Example Court, order 7."), null);
  assert.throws(() => statementIn(text.replace("transfers 9", "transfers nine")), /statement/);
  assert.throws(() => statementIn(`${text}\nand more`), /statement/);
  assert.throws(() => withStatement(text, s), /already/);
});

test("request: a statement with a field that is not what it says is refused by name, one field at a time", () => {
  const cases: [Partial<RequestStatement>, RegExp][] = [
    [{ contract: ALICE }, /contract and the token/],
    [{ token: `C${"b".repeat(55)}` }, /contract and the token/],
    [{ account: "alice" }, /the account is/],
    [{ from: T0 + 0.5 }, /the period/],
    [{ from: -1 }, /the period/],
    [{ to: T0 + 3600.5 }, /the period/],
    [{ to: T0 }, /the period/],
    [{ firstLedger: 100.5 }, /ledger range/],
    [{ lastLedger: 200.5 }, /ledger range/],
    [{ firstLedger: 201 }, /ledger range/],
    [{ transfers: 8.5 }, /8\.5 transfers/],
    [{ transfers: 0, parts: [] }, /0 transfers/],
    [{ transfers: 17 }, /17 transfers are not 2 part/],
    [{ parts: [h(0xa1), "A".repeat(64)] }, /own scope hash/],
    [{ parts: [h(0xa1), h(0xa1)] }, /own scope hash/],
  ];
  for (const [over, why] of cases) assert.throws(() => renderStatement(statement(over)), why, JSON.stringify(over));
});

test("request: a statement in the middle of a line is an error, not an ordinary order", () => {
  assert.equal(statementIn(renderStatement(statement()))!.statement.transfers, 9, "a text that is only the statement starts on a line of its own");
  assert.throws(() => statementIn(`As agreed: ${renderStatement(statement())}`), /line of its own/);
});

test("request: transfers are split in order into parts of at most MAX_ITEMS", () => {
  const xs = Array.from({ length: 2 * MAX_ITEMS + 1 }, (_, i) => i);
  assert.deepEqual(splitRequest(xs).map((p) => p.length), [MAX_ITEMS, MAX_ITEMS, 1]);
  assert.deepEqual(splitRequest(xs).flat(), xs);
});

test("request: parts that name exactly what the network shows are complete", () => {
  const f = compareRequest(statement(), read(), parts(named(read())));
  assert.equal(f.verdict, "complete", JSON.stringify(f));
});

test("request: a transfer of another account is named as such", () => {
  const all = named(read({ transfers: seen(8) }));
  const f = compareRequest(statement(), read({ transfers: seen(8) }), parts([...all, { txHash: h(50), eventIndex: 0, party: { from: BOB, to: CAROL, ledger: 150 } }]));
  assert.equal(f.verdict, "wrong");
  assert.deepEqual(f.foreign, [{ part: 2, key: `${h(50)}#0` }]);
});

test("request: a transfer of the account outside the period is named as such, and is undecided where the period was not read", () => {
  const all = named(read({ transfers: seen(8) }));
  const late = { txHash: h(51), eventIndex: 0, party: { from: ALICE, to: BOB, ledger: 90 } };
  const f = compareRequest(statement(), read({ transfers: seen(8) }), parts([...all, late]));
  assert.equal(f.verdict, "wrong");
  assert.deepEqual(f.outside, [{ part: 2, key: `${h(51)}#0` }]);
  const g = compareRequest(statement(), read({ transfers: seen(8), startKnown: false }), parts([...all, late]));
  assert.equal(g.verdict, "cannot-tell");
  assert.deepEqual(g.unread, [{ part: 2, key: `${h(51)}#0` }]);
});

test("request: a transfer left out is missing, also when the period was read only in part", () => {
  const all = named(read());
  for (const r of [read(), read({ startKnown: false })]) {
    const f = compareRequest(statement({ transfers: 8, parts: [h(0xa1)] }), r, parts(all.slice(0, 8)));
    assert.equal(f.verdict, "wrong");
    assert.deepEqual(f.missing, [{ key: `${h(9)}#0`, ledger: 109 }]);
  }
});

test("request: a transfer in two parts is an overlap", () => {
  const all = named(read({ transfers: seen(8) }));
  const f = compareRequest(statement(), read({ transfers: seen(8) }), [all, [all[0]!]]);
  assert.equal(f.verdict, "wrong");
  assert.deepEqual(f.duplicated, [{ key: `${h(1)}#0`, parts: [1, 2] }]);
});

test("request: a count that is not the parts' own is a wrong statement", () => {
  const f = compareRequest(statement({ transfers: 10 }), read(), parts(named(read())));
  assert.equal(f.verdict, "wrong");
  assert.deepEqual(f.count, { stated: 10, named: 9 });
});

test("request: never complete when the period was not read whole, a part is sealed, a transfer was not read, or something could not be judged", () => {
  const all = parts(named(read()));
  assert.equal(compareRequest(statement(), read({ startKnown: false }), all).verdict, "cannot-tell");
  assert.equal(compareRequest(statement(), read({ endKnown: false }), all).verdict, "cannot-tell");
  assert.equal(compareRequest(statement(), null, all).verdict, "cannot-tell");
  assert.equal(compareRequest(statement(), read({ bySpender: [h(77)] }), all).verdict, "cannot-tell");
  assert.equal(compareRequest(statement(), read({ undecided: [h(77)] }), all).verdict, "cannot-tell");
  const sealed = compareRequest(statement(), read(), [all[0]!, null]);
  assert.equal(sealed.verdict, "cannot-tell");
  assert.deepEqual(sealed.sealed, [2]);
  assert.deepEqual(sealed.missing, [], "what a sealed part names is not known");
  assert.match(reachOf(read({ startKnown: false }))!.en, /cannot tell before ledger 100/);
  assert.match(reachOf(read({ endKnown: false }))!.en, /cannot tell after ledger 200/);
  assert.equal(reachOf(read()), null);
});

test("request: a statement that says it read the whole period, over ledgers that are not the period, is wrong", () => {
  const f = compareRequest(statement({ firstLedger: 101 }), read(), parts(named(read())));
  assert.equal(f.verdict, "wrong");
  assert.deepEqual(f.range, { stated: [101, 200], period: [100, 200] });
  assert.equal(compareRequest(statement({ firstLedger: 101, wholePeriod: false }), read(), parts(named(read()))).verdict, "complete", "it said so, and what it names is everything");
  assert.equal(compareRequest(statement({ firstLedger: 101 }), read({ startKnown: false }), parts(named(read()))).range, null, "the period's own ledgers are not known");
});

test("request: the history archives know transactions, not event indices, and are compared by transaction", () => {
  const items = named(read()).map((t) => ({ ...t, eventIndex: 3 }));
  assert.equal(compareRequest(statement(), read({ source: "history" }), parts(items)).verdict, "complete");
  assert.equal(compareRequest(statement(), read(), parts(items)).verdict, "wrong", "the RPC knows the index");
});

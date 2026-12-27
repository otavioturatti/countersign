/**
 * The recorded run with joint accounts (src/joint-record.ts, npm run verify
 * -- --joint): the committed record passes from the file alone, every kind of
 * damage fails, and the ledger's configuration is what decides online. No
 * network: the ledger is a fake one.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { Keypair, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { TESTNET, describeCall, type AccountSigners } from "@warrant/chain";
import { fromHex } from "@warrant/core";

import { REPO_ROOT } from "../src/infra.js";
import { jointLiveChecks, jointRecordChecks, jointRecordPath, readJointRecord, type JointReader, type JointRecord } from "../src/joint-record.js";
import { parseVerifyArgs, runVerify, type VerifyDeps } from "../src/verify.js";

const recorded = (): JointRecord => readJointRecord(jointRecordPath());
const failures = (r: JointRecord) => jointRecordChecks(r).filter((l) => l.verdict !== "ok").map((l) => l.text);
const openOf = (r: JointRecord) => r.transactions.find((t) => t.hash === r.warrant.openTx)!;

/** The ledger as the record says it is, with changes. */
function ledger(r: JointRecord, o: { signers?: (a: AccountSigners) => AccountSigners; envelope?: (hash: string) => string | null; approvals?: number[]; published?: number[]; noticeAt?: number } = {}): JointReader {
  const args = (envelope: string) => describeCall(TransactionBuilder.fromXDR(envelope, TESTNET.passphrase) as Transaction).args;
  const s = r.separate!;
  const all = [...r.transactions, ...s.transactions];
  return {
    signers: async (account) => {
      const a = structuredClone([r.authority, r.organisation, s.authority].find((x) => x.account === account)!);
      return o.signers ? o.signers(a) : a;
    },
    warrant: async (contract) =>
      contract === r.contract
        ? { authority: r.authority.account, scopeHash: fromHex(args(openOf(r).envelope!)[1]!), approvals: o.approvals ?? r.warrant.approvals, delivered: r.warrant.delivered, published: r.warrant.delivered, revealedAt: 1, noticeAt: 1 }
        : { authority: s.authority.account, scopeHash: fromHex(args(s.transactions[1]!.envelope!)[1]!), approvals: [1, 2], delivered: [1, 2], published: o.published ?? [1, 2], revealedAt: 1, noticeAt: o.noticeAt ?? s.warrant.newNoticeAt },
    envelope: async (hash) => (o.envelope ? o.envelope(hash) : all.find((t) => t.hash === hash)!.envelope!),
  };
}

test("joint record: the committed run passes every check from the file alone, and holds no secret", () => {
  const r = recorded();
  assert.deepEqual(failures(r), []);
  assert.deepEqual(r.refused.map((x) => [x.account, x.method, x.code]), [["authority", "open_warrant", "txBadAuth"], ["organisation", "approve", "txBadAuth"]]);
  assert.doesNotMatch(JSON.stringify(r), /"S[A-Z2-7]{55}"/);
});

test("joint record: an account where one key is enough, or the master key is, fails", () => {
  const heavy = recorded();
  heavy.authority.signers[0]!.weight = 2;
  assert.match(failures(heavy).join("\n"), /court alone reaches/);
  const master = recorded();
  master.organisation.masterWeight = 2;
  assert.match(failures(master).join("\n"), /own key alone reaches/);
});

test("joint record: an envelope with one signature, or of another transaction, fails", () => {
  const one = recorded();
  const tx = TransactionBuilder.fromXDR(openOf(one).envelope!, TESTNET.passphrase) as Transaction;
  tx.signatures.pop();
  openOf(one).envelope = tx.toXDR();
  assert.match(failures(one).join("\n"), /open_warrant.*carries 1 valid signature/);

  const other = recorded();
  openOf(other).envelope = other.transactions.find((t) => t.hash === other.warrant.organisationApproveTx)!.envelope!;
  assert.match(failures(other).join("\n"), /open_warrant.*is NOT that transaction/);

  const forged = recorded();
  const f = TransactionBuilder.fromXDR(openOf(forged).envelope!, TESTNET.passphrase) as Transaction;
  f.signatures.pop();
  f.sign(Keypair.random());
  openOf(forged).envelope = f.toXDR();
  assert.match(failures(forged).join("\n"), /open_warrant.*carries 1 valid signature/);
});

test("joint record: a refused attempt that carried two signatures, or another answer, or none recorded, fails", () => {
  const two = recorded();
  two.refused[0]!.envelope = openOf(two).envelope!;
  assert.match(failures(two).join("\n"), /requester alone: signed by NOT that one key only/);
  const answer = recorded();
  answer.refused[1]!.errorResultXdr = "AAAAAAAAAGT////2AAAAAA=="; // txBadAuthExtra
  assert.match(failures(answer).join("\n"), /officer alone.*txBadAuthExtra/);
  const none = recorded();
  none.refused = [none.refused[0]!];
  assert.match(failures(none).join("\n"), /no refused attempt on the organisation/);
});

test("joint record: an opened amount that is not the wallet's fails", () => {
  const r = recorded();
  r.warrant.openedAmount = "1";
  assert.equal(failures(r).length, 1);
});

test("joint record, live: the ledger's own signers decide, also when the record says otherwise", async () => {
  const r = recorded();
  assert.deepEqual((await jointLiveChecks(r, ledger(r))).filter((l) => l.verdict !== "ok"), []);
  const loosened = await jointLiveChecks(r, ledger(r, { signers: (a) => ({ ...a, thresholds: { low: 1, medium: 1, high: 1 } }) }));
  const bad = loosened.filter((l) => l.verdict === "fail").map((l) => l.text).join("\n");
  assert.match(bad, /authority account .*alone reaches/);
  assert.match(bad, /organisation account: the ledger's signers and thresholds are NOT the recorded ones/);
  const absent = await jointLiveChecks(r, ledger(r, { approvals: [1] }));
  assert.equal(absent.filter((l) => l.verdict === "fail").length, 1);
});

test("joint record, live: a transaction the RPC forgot is said so and does not fail; another envelope does", async () => {
  const r = recorded();
  const gone = await jointLiveChecks(r, ledger(r, { envelope: () => null }));
  assert.equal(gone.filter((l) => l.verdict === "fail").length, 0);
  assert.equal(gone.filter((l) => l.verdict === "info" && /no longer has it/.test(l.text)).length, 2 + 6);
  const swapped = await jointLiveChecks(r, ledger(r, { envelope: () => "AAAA" }));
  assert.equal(swapped.filter((l) => l.verdict === "fail").length, 2 + 6);
});

test("verify --joint: offline reads no network, online adds the ledger, and it takes no other option", async () => {
  const out: string[] = [];
  const r = recorded();
  let reads = 0;
  const reader = ledger(r);
  const deps: VerifyDeps = {
    out: (l) => out.push(l),
    root: REPO_ROOT,
    env: {},
    reader: () => {
      throw new Error("no instance is read");
    },
    sleep: async () => undefined,
    joint: { ...reader, signers: (a) => ((reads += 1), reader.signers(a)) },
  };
  assert.equal(await runVerify(parseVerifyArgs(["--joint", "--offline"]), deps), 0);
  assert.equal(reads, 0);
  assert.equal(await runVerify(parseVerifyArgs(["--joint"]), deps), 0);
  assert.equal(reads, 3);
  assert.match(out.join("\n"), /facts checked: \d+ ok/);
  assert.throws(() => parseVerifyArgs(["--offline"]), /--offline goes with --joint/);
  assert.throws(() => parseVerifyArgs(["--joint", "--reference"]), /give it alone/);
});

test("separate processes: every hand-off of register, open, extend and publish is checked, and a missing one, a lone signature or another amount fails", () => {
  const r = recorded();
  const lines = jointRecordChecks(r).filter((l) => l.text.startsWith("separate processes"));
  assert.equal(lines.filter((l) => /carries 2 valid signature\(s\)/.test(l.text)).length, 6);
  assert.match(r.note, /CLI check/, "the stray authority on the first instance is stated");

  const missing = recorded();
  missing.separate!.transactions.splice(2, 1);
  assert.match(failures(missing).join("\n"), /holds the hand-offs/);
  for (let i = 0; i < 6; i += 1) {
    const one = recorded();
    const t = one.separate!.transactions[i]!;
    const tx = TransactionBuilder.fromXDR(t.envelope!, TESTNET.passphrase) as Transaction;
    tx.signatures.pop();
    t.envelope = tx.toXDR();
    assert.match(failures(one).join("\n"), new RegExp(`separate processes: ${t.method}.*carries 1 valid`));
  }
  const amount = recorded();
  amount.separate!.warrant.openedAmount = "1";
  assert.equal(failures(amount).length, 1);
});

test("separate processes, live: a notice date nobody moved, or a trail not published, fails", async () => {
  const r = recorded();
  for (const o of [{ noticeAt: 5 }, { published: [1] }]) {
    const bad = (await jointLiveChecks(r, ledger(r, o))).filter((l) => l.verdict === "fail").map((l) => l.text);
    assert.equal(bad.length, 1);
    assert.match(bad[0]!, /NOT/);
  }
});

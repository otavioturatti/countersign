/**
 * What the page shows of three committed records (Node only: npm run site:build
 * and the tests): the attacks sent to the testnet, the run of the joint
 * accounts and the public run on three machines. The build puts these few fields into site/app.js in place of the
 * whole files, whose envelopes and events the page does not show, and stops
 * at a record whose own checks fail.
 */

import { ATTACKS_RECORD, loadAttackRecord, recordChecks, type AttackRecord } from "../../packages/tools/src/attacks/record.js";
import type { CheckLine } from "../../packages/tools/src/checks.js";
import { jointRecordChecks, jointRecordPath, readJointRecord, type JointAccount, type JointRecord } from "../../packages/tools/src/joint-record.js";
import { machinesRecordChecks, machinesRecordPath, readMachinesRecord, type MachinesRecord } from "../../packages/tools/src/machines/record.js";

function mustAgree(what: string, lines: CheckLine[]): void {
  const bad = lines.filter((l) => l.verdict === "fail").map((l) => l.text);
  if (bad.length) throw new Error(`${what} does not agree with itself: ${bad.join("; ")}`);
}

export function trimAttacks(r: AttackRecord) {
  mustAgree("the record of the attacks", recordChecks(r));
  return {
    run: r.run,
    contract: r.contract,
    attacks: r.attacks.map((a) => ({ id: a.id, what: a.what, expected: a.expected, onChain: { code: a.onChain.code }, hash: a.hash })),
    honest: r.honest.map((s) => ({ hash: s.hash })),
  };
}

const trimAccount = (a: JointAccount) => ({ account: a.account, masterWeight: a.masterWeight, thresholds: { medium: a.thresholds.medium }, signers: a.signers.map((s) => ({ key: s.key, weight: s.weight })), names: a.names, setupTx: a.setupTx });

export function trimJoint(r: JointRecord) {
  mustAgree("the record of the joint accounts", jointRecordChecks(r));
  if (!r.separate) throw new Error("the record of the joint accounts has no run in separate processes (npm run demo:joint -- --separate --record)");
  return {
    recordedAt: r.recordedAt,
    contract: r.contract,
    authority: trimAccount(r.authority),
    organisation: { ...trimAccount(r.organisation), seat: r.organisation.seat },
    refused: r.refused.map((x) => ({ what: x.what, account: x.account as string, code: x.code })),
    warrant: { id: r.warrant.id, openTx: r.warrant.openTx, organisationApproveTx: r.warrant.organisationApproveTx },
    separate: { recordedAt: r.separate.recordedAt, contract: r.separate.contract, warrant: { openTx: r.separate.warrant.openTx } },
  };
}

export function trimMachines(r: MachinesRecord) {
  mustAgree("the record of the three machines", machinesRecordChecks(r));
  const { run, systems, finishedAt, warrant, opened, transactions } = r.machines;
  if (!run.url || run.jobs?.length !== 5) throw new Error("the record of the three machines is not of a public run with its five jobs");
  return {
    contract: r.contract,
    machines: {
      run: { url: run.url, jobs: run.jobs.map((j) => ({ name: j.name, url: j.url })) },
      finishedAt,
      systems: systems.map((s) => ({ index: s.index, address: s.address, os: s.os })),
      warrant,
      opened: { transfer: opened.transfer, amount: opened.amount, walletAmount: opened.walletAmount },
      transactions: transactions.filter((t) => t.fn === "deliver").map((t) => ({ hash: t.hash, source: t.source, fn: t.fn })),
    },
  };
}

export type AttacksShown = ReturnType<typeof trimAttacks>;
export type JointShown = ReturnType<typeof trimJoint>;
export type MachinesShown = ReturnType<typeof trimMachines>;

/** The records the page's code imports and what the build puts in their place. */
export const RECORDS: { path: string; shown: () => AttacksShown | JointShown | MachinesShown }[] = [
  { path: ATTACKS_RECORD, shown: () => trimAttacks(loadAttackRecord()) },
  { path: jointRecordPath(), shown: () => trimJoint(readJointRecord(jointRecordPath())) },
  { path: machinesRecordPath(), shown: () => trimMachines(readMachinesRecord(machinesRecordPath())) },
];

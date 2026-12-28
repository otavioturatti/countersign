/**
 * What the page shows of three committed records (Node only: npm run site:build
 * and the tests): the attacks sent to the testnet, the run of the joint
 * accounts, the request by account and period and the public run on three machines. The build puts these few fields into site/app.js in place of the
 * whole files, whose envelopes and events the page does not show, and stops
 * at a record whose own checks fail.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ATTACKS_RECORD, loadAttackRecord, recordChecks, type AttackRecord } from "../../packages/tools/src/attacks/record.js";
import type { CheckLine } from "../../packages/tools/src/checks.js";
import { jointRecordChecks, jointRecordPath, readJointRecord, type JointAccount, type JointRecord } from "../../packages/tools/src/joint-record.js";
import { partIds, requestChecks, requestsOf } from "../../packages/tools/src/request-checks.js";
import { parseSnapshot, type Snapshot } from "../../packages/tools/src/snapshot.js";
import { utcText } from "@warrant/core";
import { REPO_ROOT } from "./paths.js";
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

export const REQUEST_RECORD = join(REPO_ROOT, "contracts", "warrant", "evidence", "testnet-request-dec27.json");

/** The fields of the request's record the page uses. */
export interface RequestRecord {
  date: string;
  contract: string;
  request: { account: string; from: string; until: string };
  transfers: { count: number; list: { named: boolean }[] };
  transactions: { what: string; hash: string }[];
}

export const loadRequestRecord = (): RequestRecord => JSON.parse(readFileSync(REQUEST_RECORD, "utf8")) as RequestRecord;
export const loadRequestSnapshot = (): Snapshot => parseSnapshot(readFileSync(join(REPO_ROOT, "reference", "request-snapshot.json"), "utf8"));

/** The request, once the snapshot's own checks say that warrants 1 and 2 are its parts and are complete, and that warrant 3 was refused. */
export function trimRequest(r: RequestRecord, s: Snapshot): RequestRecord {
  if (s.contract !== r.contract) throw new Error("the record of the request and its snapshot are of another instance");
  const g = requestsOf(s.warrants).groups[0];
  if (!g) throw new Error("the snapshot of the request holds no published request");
  const lines = requestChecks(s, g, s.requests?.find((x) => x.statement === g.text)?.read ?? null);
  mustAgree("the record of the request", lines);
  const named = r.transfers.list.filter((t) => t.named).length;
  const same = g.statement.account === r.request.account && utcText(g.statement.from) === r.request.from && utcText(g.statement.to) === r.request.until && g.statement.transfers === named;
  if (!same || partIds(g).join() !== "1,2" || !lines.some((l) => l.verdict === "ok" && l.text.startsWith("COMPLETE")) || s.warrants[2]?.status.state !== "Rejected") throw new Error("the record of the request is not what its snapshot shows");
  const opened = r.transactions.filter((t) => /^warrant \d+ opened/.test(t.what));
  for (const [i, t] of opened.entries()) if (!s.events.some((e) => e.name === "warrant_opened" && e.topics[0] === i + 1 && e.txHash === t.hash)) throw new Error(`warrant ${i + 1} was not opened by ${t.hash}`);
  return {
    date: r.date,
    contract: r.contract,
    request: { account: r.request.account, from: r.request.from, until: r.request.until },
    transfers: { count: r.transfers.count, list: r.transfers.list.map((t) => ({ named: t.named })) },
    transactions: opened.map((t) => ({ what: t.what, hash: t.hash })),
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
      // The transaction that completed each guardian's delivery: the last of its eight parts, or the one sealed bundle.
      transactions: systems.flatMap((s) => transactions.filter((t) => /^deliver(_item)?$/.test(t.fn) && t.source === s.address).slice(-1)).map((t) => ({ hash: t.hash, source: t.source, fn: t.fn })),
    },
  };
}

export type AttacksShown = ReturnType<typeof trimAttacks>;
export type JointShown = ReturnType<typeof trimJoint>;
export type MachinesShown = ReturnType<typeof trimMachines>;

/** The records the page's code imports and what the build puts in their place. */
export const RECORDS: { path: string; shown: () => AttacksShown | JointShown | RequestRecord | MachinesShown }[] = [
  { path: ATTACKS_RECORD, shown: () => trimAttacks(loadAttackRecord()) },
  { path: jointRecordPath(), shown: () => trimJoint(readJointRecord(jointRecordPath())) },
  { path: REQUEST_RECORD, shown: () => trimRequest(loadRequestRecord(), loadRequestSnapshot()) },
  { path: machinesRecordPath(), shown: () => trimMachines(readMachinesRecord(machinesRecordPath())) },
];

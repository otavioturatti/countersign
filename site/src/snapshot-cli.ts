/**
 * npm run site:snapshot: reads every instance the transparency page lists
 * from the testnet and writes the archive the page falls back on,
 * site/data/archive.js. Read-only: it signs and sends nothing.
 *
 *   npm run site:snapshot              read, merge with the archive in the repository, write it
 *   npm run site:snapshot -- --people  read only the instance of reference/three-people.json, and add it to the archive in
 *                                      the repository, everything else in it as it is; refused until its guardians have
 *                                      made the key and no account can replace it in the registry
 *   npm run site:snapshot -- --check   read and compare with the archive, write nothing
 *
 * The new archive keeps what the old one holds and the chain no longer
 * serves (events older than the RPC's 7 days, the state of an instance
 * whose entries expired). If the chain contradicts the old archive, nothing
 * is written and the command exits with 1.
 */

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { PublishedDocument, SealedDocument } from "../../packages/chain/src/instance.js";
import type { EventRef } from "../../packages/chain/src/types.js";
import { namedGuardians } from "../../packages/tools/src/collect.js";
import { LiveReader } from "../../packages/tools/src/live.js";
import { readRefusedParts } from "../../packages/tools/src/refused.js";
import { eventKey } from "../../packages/tools/src/snapshot.js";

import { ARCHIVE_KIND, ARCHIVE_VERSION, archiveFromScript, archiveScript, eventsOf, notReady, type Archive, type InstanceRecord, type PeopleArchive, type Pin } from "./archive.js";
import { compareRecords } from "./compare.js";
import { mergeRecord } from "./merge.js";
import { readInstances, type ReadOptions, type TransferSource } from "./reader.js";
import { TESTNET_RPC, makeRpc, type Rpc } from "./rpc.js";
import { ARCHIVE_PATH, REPO_ROOT, SITE_DIR } from "./paths.js";
import { PAGE_PINS } from "./recheck.js";
import { accessLines } from "./registry.js";
import { REGISTRY_CALLS, RUNS, type RecordedTx } from "./runs.js";

export { ARCHIVE_PATH, REPO_ROOT, SITE_DIR };

export function loadPins(root = REPO_ROOT): Pin[] {
  const file = JSON.parse(readFileSync(join(root, "deployments/warrant-wasm.json"), "utf8")) as { pins: (Pin & { crate: string })[] };
  return file.pins
    .filter((p) => p.crate === "contracts/warrant")
    .map((p) => ({ name: p.name, sha256: p.sha256, commit: p.commit, ...(p.role ? { role: p.role } : {}), ...(p.supersededBy ? { supersededBy: p.supersededBy } : {}), ...(p.lacks ? { lacks: p.lacks } : {}) }));
}

export function loadReferenceFile(root = REPO_ROOT): Record<string, unknown> {
  return JSON.parse(readFileSync(join(root, "reference/testnet.json"), "utf8")) as Record<string, unknown>;
}

/** The file of the three people's second instance. The page knows of it only through the archive. */
export const PEOPLE_FILE = "reference/three-people.json";

export function loadPeopleFile(root = REPO_ROOT): Record<string, unknown> | null {
  const path = join(root, PEOPLE_FILE);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>) : null;
}

/** What the run recorded of that instance in contracts/warrant/evidence: the file's name, and the transactions that set its registry up. */
export function peopleEvidence(file: Record<string, unknown>, root = REPO_ROOT): Pick<PeopleArchive, "evidence" | "recordedTxs"> {
  const dir = join(root, "contracts/warrant/evidence");
  type Run = { contract?: string; registryCalls?: { call: string; what: string; hash: string }[] };
  const found = readdirSync(dir)
    .filter((f) => /^testnet-.*\.json$/.test(f))
    .map((f) => ({ f, run: JSON.parse(readFileSync(join(dir, f), "utf8")) as Run }))
    .find((x) => x.run.contract === file.contract && x.run.registryCalls);
  const calls: RecordedTx[] = (found?.run.registryCalls ?? []).map((c) => ({ hash: c.hash, what: (REGISTRY_CALLS as Record<string, string>)[c.call] ?? c.what }));
  const own = (hash: unknown, what: string): RecordedTx[] => (typeof hash === "string" && !calls.some((c) => c.hash === hash) ? [{ hash, what }] : []);
  const first = calls.filter((c) => c.what === REGISTRY_CALLS.deploy);
  return {
    evidence: found?.f ?? null,
    recordedTxs: [...first, ...own(file.deployTx, "The operator deploys the Countersign contract"), ...own(file.grantTx, REGISTRY_CALLS.grant_role), ...calls.filter((c) => !first.includes(c))],
  };
}

export function loadArchive(path = ARCHIVE_PATH): Archive | null {
  return existsSync(path) ? archiveFromScript(readFileSync(path, "utf8")) : null;
}

/** The reference instance's read options, from its instance file. */
export function referenceOptions(f: Record<string, unknown>): ReadOptions {
  const guardians = namedGuardians(f.guardians as { index: number; address: string; x25519: string; label?: string }[] | undefined);
  const previousGuardians = namedGuardians(f.previousGuardians as { index: number; address: string; x25519: string; label?: string }[] | undefined);
  return {
    ...(typeof f.deployedLedger === "number" ? { deployedLedger: f.deployedLedger } : {}),
    ...(typeof f.registry === "string" ? { registry: f.registry } : {}),
    ...(typeof f.auditorId === "number" ? { auditorId: f.auditorId } : {}),
    ...(typeof f.token === "string" ? { token: f.token } : {}),
    ...(f.labels ? { labels: f.labels as Record<string, string> } : {}),
    ...(f.documents ? { documents: f.documents as Record<string, string> } : {}),
    ...(f.sealedDocuments ? { sealedDocuments: f.sealedDocuments as Record<string, SealedDocument> } : {}),
    ...(f.publishedDocuments ? { publishedDocuments: f.publishedDocuments as Record<string, PublishedDocument> } : {}),
    ...(guardians ? { guardians } : {}),
    ...(previousGuardians ? { previousGuardians } : {}),
  };
}

/**
 * Transfers read with the verifier's own live reader (Node only: it needs the SDK's event parser). A transfer it
 * could not read is null with the reason, which collect() puts in the snapshot's gaps (audit of Dec 18, F3).
 */
function transferSource(contract: string, token: string): TransferSource {
  const live = new LiveReader({ contract, registry: "", auditorId: 0, token });
  return Object.assign((ref: EventRef) => live.transfer(ref), { whyNot: (ref: EventRef) => live.whyNot(ref) });
}

/** The refused parts, from Horizon (Node only: it needs the SDK's decoder). */
const refusedSource = (contract: string): NonNullable<ReadOptions["refusedParts"]> => (accounts, fromLedger) => readRefusedParts({ contract, accounts, ...(fromLedger !== undefined ? { fromLedger } : {}) });

export interface SnapshotResult {
  archive: Archive;
  conflicts: string[];
  report: string[];
}

/** The three people's instance alone, read and merged with what the archive holds of it. */
export async function takePeople(rpc: Rpc, previous: Archive | null, root = REPO_ROOT, withTransfers = true): Promise<{ people: PeopleArchive | null; why: string; conflicts: string[] }> {
  const file = loadPeopleFile(root);
  if (!file) return { people: null, why: `${PEOPLE_FILE} is not in the repository`, conflicts: [] };
  if (typeof file.contract !== "string") throw new Error(`${PEOPLE_FILE} names no contract`);
  const contract = file.contract;
  const o = referenceOptions(file);
  const { records } = await readInstances(rpc, [{ contract, options: { ...o, ...(withTransfers ? { transfers: transferSource(contract, o.token ?? ""), refusedParts: refusedSource(contract) } : {}) } }], null);
  const fresh = records.find((r) => r.contract === contract);
  if (!fresh?.snapshot) throw new Error(`${contract}, named in ${PEOPLE_FILE}, could not be read${fresh?.gaps.length ? `: ${fresh.gaps.join("; ")}` : ""}`);
  const closed = (await accessLines(rpc, contract, [...PAGE_PINS])).find((l) => l.verdict === "ok")?.text ?? "";
  const why = notReady(fresh, closed);
  if (why) return { people: null, why: `${contract}, named in ${PEOPLE_FILE}, is not ready: ${why}`, conflicts: [] };
  const before = previous?.people?.record;
  const m = mergeRecord(before?.contract === contract ? before : undefined, fresh);
  return { people: { file, record: m.record, registryClosed: closed, ...peopleEvidence(file, root) }, why: "", conflicts: m.conflicts.map((c) => `${contract}: ${c}`) };
}

export async function takeSnapshot(rpc: Rpc, previous: Archive | null, root = REPO_ROOT, withTransfers = true): Promise<SnapshotResult> {
  const reference = loadReferenceFile(root);
  const refContract = typeof reference.contract === "string" ? reference.contract : null;
  const items: { contract: string; options?: ReadOptions }[] = RUNS.map((r) => ({
    contract: r.contract,
    options: {
      ...(r.token ? { token: r.token } : {}),
      ...(r.labels ? { labels: r.labels } : {}),
      ...(r.documents ? { documents: r.documents } : {}),
      ...(r.sealedDocuments ? { sealedDocuments: r.sealedDocuments } : {}),
      ...(r.publishedDocuments ? { publishedDocuments: r.publishedDocuments } : {}),
      ...(withTransfers ? { transfers: transferSource(r.contract, r.token ?? ""), refusedParts: refusedSource(r.contract) } : {}),
    },
  }));
  if (refContract) {
    const o = referenceOptions(reference);
    items.unshift({ contract: refContract, options: { ...o, ...(withTransfers ? { transfers: transferSource(refContract, o.token ?? ""), refusedParts: refusedSource(refContract) } : {}) } });
  }
  const { records, scan } = await readInstances(rpc, items, null);
  const conflicts: string[] = [];
  const report: string[] = [];
  const out: Record<string, InstanceRecord> = {};
  let refRecord: InstanceRecord | null = null;
  for (const fresh of records) {
    const prev = fresh.contract === refContract ? (previous?.reference.record ?? undefined) : previous?.records[fresh.contract];
    const m = mergeRecord(prev?.contract === fresh.contract ? prev : undefined, fresh);
    for (const c of m.conflicts) conflicts.push(`${fresh.contract}: ${c}`);
    const run = RUNS.find((r) => r.contract === fresh.contract);
    const rec = m.record;
    if (rec.snapshot && run?.transferLabels) {
      for (const t of rec.snapshot.transfers) {
        const label = run.transferLabels[eventKey(t.event)];
        if (label) t.label = label;
      }
    }
    const n = (rec.snapshot?.events ?? rec.events ?? []).length;
    report.push(`${fresh.contract} ${rec.format}${rec.stateFrom ? ` (state kept from ${rec.stateFrom})` : ""}: ${n} events, ${rec.snapshot?.warrants.length ?? rec.older?.warrants.length ?? 0} warrant(s)`);
    if (fresh.contract === refContract) refRecord = rec;
    else out[fresh.contract] = rec;
  }
  const second = await takePeople(rpc, previous, root, withTransfers);
  conflicts.push(...second.conflicts);
  if (second.people) report.push(`${second.people.record.contract} (${PEOPLE_FILE}): ${eventsOf(second.people.record).length} events, ${second.people.record.snapshot!.warrants.length} warrant(s)`);
  else report.push(`not in the archive: ${second.why}`);
  const archive: Archive = {
    kind: ARCHIVE_KIND,
    version: ARCHIVE_VERSION,
    network: "testnet",
    takenAt: records[0]?.readAt.iso ?? new Date().toISOString(),
    ledger: scan.to,
    rpc: TESTNET_RPC,
    rpcWindow: { oldestLedger: scan.oldestLedger, latestLedger: scan.to },
    reference: { file: reference, record: refRecord },
    ...(second.people ? { people: second.people } : {}),
    records: out,
    pins: loadPins(root),
  };
  return { archive, conflicts, report };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]!.replace(/^\/\*\*?|^ \* ?/gm, "")}\n`);
    return;
  }
  const check = argv.includes("--check");
  const previous = loadArchive();
  if (argv.includes("--people")) {
    if (check || !previous) throw new Error(check ? "--people and --check do not go together" : `no archive at ${ARCHIVE_PATH}`);
    process.stdout.write(`Reading the instance of ${PEOPLE_FILE} from ${TESTNET_RPC} (read-only)...\n`);
    const { people, why, conflicts } = await takePeople(makeRpc(), previous);
    if (!people) throw new Error(`${why}. Nothing was written`);
    if (conflicts.length > 0) throw new Error(`the chain contradicts the archive in the repository, nothing was written: ${conflicts.join("; ")}`);
    const { kind, version, network, takenAt, ledger, rpc, rpcWindow, reference, records, pins } = previous;
    writeFileSync(ARCHIVE_PATH, archiveScript({ kind, version, network, takenAt, ledger, rpc, rpcWindow, reference, people, records, pins }));
    const s = people.record.snapshot!;
    process.stdout.write(`${people.record.contract}: ${s.events.length} events, ${s.warrants.length} warrant(s), ${s.transfers.length} transfer(s)${people.evidence ? `, evidence ${people.evidence}` : ", no evidence file yet"}\n`);
    for (const g of people.record.gaps) process.stdout.write(`  not available: ${g}\n`);
    process.stdout.write(`Wrote ${ARCHIVE_PATH.slice(REPO_ROOT.length + 1)}.\n`);
    return;
  }
  process.stdout.write(`Reading ${RUNS.length} demonstration instance(s) and reference/testnet.json from ${TESTNET_RPC} (read-only)...\n`);
  const rpc = makeRpc();
  if (check) {
    if (!previous) throw new Error(`no archive at ${ARCHIVE_PATH}`);
    const { archive } = await takeSnapshot(rpc, null, REPO_ROOT, false);
    let bad = 0;
    const pairs: [string, InstanceRecord][] = [...Object.entries(archive.records), ...(archive.people ? ([[archive.people.record.contract, archive.people.record]] as [string, InstanceRecord][]) : []), ...(archive.reference.record ? ([[archive.reference.record.contract, archive.reference.record]] as [string, InstanceRecord][]) : [])];
    const archived = (c: string) => (previous.reference.record?.contract === c ? previous.reference.record : previous.people?.record.contract === c ? previous.people.record : previous.records[c]);
    for (const [c, live] of pairs) {
      const a = archived(c);
      if (!a) {
        process.stdout.write(`${c}: not in the archive\n`);
        continue;
      }
      const cmp = compareRecords(a, live);
      process.stdout.write(`${c}: ${cmp.agreement}, ${cmp.factsMatched}/${cmp.factsCompared} facts, ${cmp.events.matched} events matched, ${cmp.events.archiveOnly} archive only, ${cmp.events.newSinceArchive} new\n`);
      for (const d of cmp.differences) process.stdout.write(`  differs: ${d}\n`);
      if (cmp.agreement === "differs") bad += 1;
    }
    process.exitCode = bad > 0 ? 1 : 0;
    return;
  }
  const r = await takeSnapshot(rpc, previous);
  for (const l of r.report) process.stdout.write(`  ${l}\n`);
  if (r.conflicts.length > 0) {
    for (const c of r.conflicts) process.stderr.write(`conflict: ${c}\n`);
    process.stderr.write("The chain contradicts the archive in the repository: nothing was written.\n");
    process.exitCode = 1;
    return;
  }
  writeFileSync(ARCHIVE_PATH, archiveScript(r.archive));
  process.stdout.write(`Wrote ${ARCHIVE_PATH.slice(REPO_ROOT.length + 1)} (ledger ${r.archive.ledger}, ${r.archive.takenAt}).\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    process.stderr.write(`error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  });
}

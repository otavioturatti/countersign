/**
 * Writes the RPC recordings the site tests replay (site/test/fixtures):
 * one instance on the current build in V080 mode, one in Bound mode with a
 * proof of possession, one on an older build, and the reference instance as
 * the page's "Check it now" reads it. Read-only.
 *
 *   npx tsx site/test/record.ts [--reference | --registry | --reference-registry | --people | --no-admin | --inspect]
 *     --people: the instance of reference/three-people.json only (rpc-three-people.json), once site:snapshot --people has it in the archive;
 *     --no-admin: the rehearsal of that one (rpc-no-admin.json), from reference/no-admin.json;
 *     --inspect: the tokens the tests of "Check any confidential token" ask about (rpc-inspect.json);
 *     --reference: that one only; --registry: adds the reads of each registry's roles to the recordings there are;
 *     --reference-registry: reads again who holds the roles of the reference instance's registry, and keeps the
 *     rest of its recording (the RPC forgets the transfer in it after 7 days, and a contract's roles can change)
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { inspect } from "../src/inspect.js";
import { EXAMPLES } from "../src/inspect-view.js";
import { liveCheck } from "../src/live-check.js";
import { referenceOptions } from "../src/main.js";
import { readInstance } from "../src/reader.js";
import { accessLines } from "../src/registry.js";
import { makeRpc, type Rpc } from "../src/rpc.js";
import { NO_ADMIN, RUNS } from "../src/runs.js";
import { PAGE_PINS } from "../src/recheck.js";
import type { InstanceRecord } from "../src/archive.js";
import { REPO_ROOT, loadArchive } from "../src/snapshot-cli.js";

import { FIXTURES, loadRecording, recording, type Recording } from "./rpc-fixture.js";

export const RECORDED = [
  { file: "rpc-full-demo.json", contract: "CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW" },
  { file: "rpc-pop.json", contract: "CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT" },
  { file: "rpc-phase2.json", contract: "CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC" },
];

/** Who can replace the registry's key, added to what a recording holds: its older answers are of transactions the RPC has forgotten since. */
async function addRegistry(rpc: Rpc): Promise<void> {
  for (const file of ["rpc-full-demo.json", "rpc-pop.json"]) {
    const rec = loadRecording(file);
    const calls: Record<string, unknown> = {};
    await accessLines(recording(rpc, calls), rec.contract, PAGE_PINS);
    rec.calls = { ...calls, ...rec.calls };
    writeFileSync(join(FIXTURES, file), `${JSON.stringify(rec, null, 1)}\n`);
    process.stdout.write(`${file}: ${Object.keys(rec.calls).length} calls\n`);
  }
}

/** The reference instance's recording with the registry's roles as they are now, in place of the ones it holds. */
async function renewReferenceRegistry(rpc: Rpc): Promise<void> {
  const rec = loadRecording("rpc-reference.json");
  const calls: Record<string, unknown> = {};
  const lines = await accessLines(recording(rpc, calls), rec.contract, PAGE_PINS);
  if (lines.some((l) => l.verdict === "unchecked")) throw new Error(`nothing written: ${lines.map((l) => l.text).join("; ")}`);
  rec.calls = { ...rec.calls, ...calls };
  rec.registryRecordedAt = new Date().toISOString();
  writeFileSync(join(FIXTURES, "rpc-reference.json"), `${JSON.stringify(rec, null, 1)}\n`);
  process.stdout.write(`rpc-reference.json: ${Object.keys(calls).length} of ${Object.keys(rec.calls).length} calls read again\n${lines.map((l) => `${l.verdict} ${l.text}\n`).join("")}`);
}

/** One instance as the page's live check reads it, from its instance file. */
async function recordPeople(rpc: Rpc, name: string, file: Record<string, unknown>, archived: InstanceRecord): Promise<void> {
  const calls: Record<string, unknown> = {};
  await liveCheck({ rpc: recording(rpc, calls), contract: archived.contract, options: referenceOptions(file), archived, pins: PAGE_PINS });
  const rec: Recording = { note: `Soroban testnet RPC answers to the page's live check of the instance of reference/${name}.json, recorded by site/test/record.ts; replayed by the site tests.`, contract: archived.contract, recordedAt: new Date().toISOString(), calls };
  writeFileSync(join(FIXTURES, `rpc-${name}.json`), `${JSON.stringify(rec, null, 1)}\n`);
  process.stdout.write(`rpc-${name}.json: ${Object.keys(calls).length} calls\n`);
}

/** Our two example tokens, the reference token, the reference registry (a contract, not a token) and an address with nothing on the testnet. */
async function recordInspect(rpc: Rpc): Promise<void> {
  const calls: Record<string, unknown> = {};
  for (const token of [...EXAMPLES.map((x) => x.token), "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO", "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU", "CBMEYDHUGZRLMDI5H6URYGZ2XNBBQDQG7C6Z3JXYRMTADX6F24RXVDW4"]) {
    const r = await inspect(recording(rpc, calls), token);
    process.stdout.write(`${token}: ${r.verdict.text}\n`);
  }
  const rec: Recording = { note: "Soroban testnet RPC answers to the page's check of any token, recorded by site/test/record.ts; replayed by the site tests.", contract: EXAMPLES[0].token, recordedAt: new Date().toISOString(), calls };
  writeFileSync(join(FIXTURES, "rpc-inspect.json"), `${JSON.stringify(rec, null, 1)}\n`);
}

async function main(): Promise<void> {
  const rpc = makeRpc();
  if (process.argv.includes("--inspect")) return recordInspect(rpc);
  if (process.argv.includes("--people")) {
    const people = loadArchive()?.people;
    if (!people) throw new Error("the archive has no reference/three-people.json: run npm run site:snapshot -- --people");
    return recordPeople(rpc, "three-people", people.file, people.record);
  }
  if (process.argv.includes("--no-admin")) return recordPeople(rpc, "no-admin", JSON.parse(readFileSync(join(REPO_ROOT, "reference/no-admin.json"), "utf8")) as Record<string, unknown>, loadArchive()!.records[NO_ADMIN]!);
  if (process.argv.includes("--reference-registry")) return renewReferenceRegistry(rpc);
  if (process.argv.includes("--registry")) return addRegistry(rpc);
  for (const r of process.argv.includes("--reference") ? [] : RECORDED) {
    const run = RUNS.find((x) => x.contract === r.contract);
    if (!run) throw new Error(`${r.contract} is not in site/src/runs.ts`);
    const calls: Record<string, unknown> = {};
    // With the run's token, as the page reads it: its wiring is read too (verification of Dec 20, N1).
    await readInstance(recording(rpc, calls), r.contract, { ...(run.token ? { token: run.token } : {}), ...(run.labels ? { labels: run.labels } : {}), ...(run.documents ? { documents: run.documents } : {}), ...(run.sealedDocuments ? { sealedDocuments: run.sealedDocuments } : {}), ...(run.publishedDocuments ? { publishedDocuments: run.publishedDocuments } : {}) });
    const rec: Recording = { note: "Soroban testnet RPC answers recorded by site/test/record.ts; replayed by the site tests.", contract: r.contract, recordedAt: new Date().toISOString(), calls };
    writeFileSync(join(FIXTURES, r.file), `${JSON.stringify(rec, null, 1)}\n`);
    process.stdout.write(`${r.file}: ${Object.keys(calls).length} calls\n`);
  }
  const { file, record } = loadArchive()!.reference;
  const calls: Record<string, unknown> = {};
  await liveCheck({ rpc: recording(rpc, calls), contract: record!.contract, options: referenceOptions(file), archived: record, pins: PAGE_PINS });
  const rec: Recording = { note: "Soroban testnet RPC answers to the page's live check of the reference instance, recorded by site/test/record.ts; replayed by the site tests.", contract: record!.contract, recordedAt: new Date().toISOString(), calls };
  writeFileSync(join(FIXTURES, "rpc-reference.json"), `${JSON.stringify(rec, null, 1)}\n`);
  process.stdout.write(`rpc-reference.json: ${Object.keys(calls).length} calls\n`);
}

main().catch((err: unknown) => {
  process.stderr.write(`error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});

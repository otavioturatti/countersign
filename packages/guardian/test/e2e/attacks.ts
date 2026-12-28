/**
 * npm run attacks: 27 attacks on a fresh testnet instance, each sent as a real
 * transaction that must end FAILED because the contract refused it.
 *
 *   npm run attacks                     run them (testnet, about 15 minutes); the record goes to
 *                                       .warrant-demo/attacks/testnet-attacks.json
 *   npm run attacks -- --record         write it to contracts/warrant/evidence instead (the versioned record)
 *   npm run attacks -- --check [file]   check a record against itself, no network (npm run judge runs this);
 *                                       contracts/warrant/evidence/testnet-attacks-dec20.json is the run of
 *                                       18 of them on the earlier build, warrant-dec20
 *
 * npm run verify -- --attacks [file] asks the testnet for each transaction of
 * the record. Exit code 0 when every attack was refused as expected (or every
 * check passed), 1 otherwise, 2 on bad usage.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";

import { errorMessage } from "@warrant/chain";

import { REPO_ROOT, demoDir } from "../../../tools/src/infra.js";
import { bold, checkLine, stdout, type Sink } from "../../../tools/src/ui.js";
import { summary } from "../../../tools/src/verify.js";
import { ATTACKS_RECORD, loadAttackRecord, recordChecks } from "../../../tools/src/attacks/record.js";
import { usage } from "../../../tools/src/usage.js";

export type AttacksArgs = { kind: "run"; out: string } | { kind: "check"; path: string };

export function parseAttacksArgs(argv: string[], env: Record<string, string | undefined> = process.env): AttacksArgs {
  const [a, b, ...rest] = argv;
  if (a === undefined) return { kind: "run", out: join(demoDir(env), "attacks", "testnet-attacks.json") };
  if (a === "--record" && b === undefined) return { kind: "run", out: ATTACKS_RECORD };
  if (a === "--check" && rest.length === 0 && !b?.startsWith("--")) return { kind: "check", path: b ?? ATTACKS_RECORD };
  throw new Error(`unknown option ${argv.join(" ")} (npm run attacks -- --help)`);
}

export function checkRecord(path: string, out: Sink): number {
  out(bold("Attacks refused on testnet: the record against itself (no network)"));
  const r = loadAttackRecord(path);
  out(`run ${r.run}, contract ${r.contract}`);
  const lines = recordChecks(r);
  for (const l of lines) out(checkLine(l));
  return summary(out, lines);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(usage(import.meta.url, { flags: ["--record"], values: ["--check"] }));
    return;
  }
  let a: AttacksArgs;
  try {
    a = parseAttacksArgs(argv);
  } catch (err) {
    process.stderr.write(`${errorMessage(err)}\n`);
    process.exitCode = 2;
    return;
  }
  if (a.kind === "check") {
    process.exitCode = checkRecord(a.path, stdout);
    return;
  }
  // The folders of this run's throwaway guardians and courts: clear text, nothing in this computer's keystore, deleted at the end.
  process.env.WARRANT_KEYSTORE = "off";
  const tmp = mkdtempSync(join(tmpdir(), "warrant-attacks-"));
  try {
    const { runAttacks } = await import("./attacks-run.js");
    stdout(bold("npm run attacks: attacks on a fresh testnet instance, each one a real transaction\n"));
    const record = await runAttacks(tmp, stdout);
    mkdirSync(dirname(a.out), { recursive: true });
    writeFileSync(a.out, `${JSON.stringify(record, null, 2)}\n`);
    stdout("");
    process.exitCode = checkRecord(a.out, stdout);
    const coded = record.attacks.filter((x) => x.onChain.code !== null).length;
    stdout(`\n${record.attacks.length} attacks, each FAILED on testnet; the contract's own error code was read from the chain's diagnostics for ${coded} of them.`);
    stdout(`Record: ${relative(REPO_ROOT, a.out)}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    process.stderr.write(`error: ${errorMessage(err)}\n`);
    process.exitCode = 1;
  });
}

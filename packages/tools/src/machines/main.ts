/**
 * npm run machines: three guardians on three computers that share nothing but
 * the public testnet (.github/workflows/machines.yml runs it on GitHub).
 *
 *   npm run machines -- check [<record>]    read-only: the contract's guardians are the recorded
 *                                           addresses, and their own accounts sent the ceremony, the
 *                                           approvals and the deliveries (default record:
 *                                           reference/machines-testnet.json; add --expect G...,G...,G...
 *                                           to compare with the addresses the jobs printed, and
 *                                           --history to read every transaction from the network's
 *                                           history archives, which it does by itself for those the
 *                                           RPC forgot, after about 7 days; --offline reads no
 *                                           network: the record against its own signed transactions)
 *   npm run machines -- local               the same run as four processes on this computer, about 15 minutes
 *   npm run machines -- guardian <1|2|3>    one guardian machine
 *   npm run machines -- coordinator         the fourth machine: issuer, sender's wallet and authority
 *
 * The roles take the run from GITHUB_REPOSITORY, GITHUB_RUN_ID and
 * GITHUB_RUN_ATTEMPT; the coordinator writes the record to --out <file>
 * (machines-testnet.json). Exit code of check: 0 all ok, 1 a check failed, 3
 * something was not checked. The run's own check is npm run verify --
 * --instance <record>.
 */

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { WarrantClient, errorMessage, rpcServer } from "@warrant/chain";

import { checkHistory } from "../history.js";
import { REPO_ROOT } from "../infra.js";
import { describeEnvelope } from "../live.js";
import { bold, checkLine, dim, stdout } from "../ui.js";
import { ADVICE } from "./arrivals.js";
import { plain } from "./board.js";
import { coordinatorRole } from "./coordinator.js";
import { guardianRole } from "./guardian-machine.js";
import { cleanUp, machine, type Machine } from "./machine.js";
import { NOT_SHOWN, checkMachines, exitCode, machinesRecordChecks, machinesRecordPath, parseExpected, readMachinesRecord, recordPlace, type MachinesPort, type MachinesRecord } from "./record.js";
import { commandLine, usage, type Accepts } from "../usage.js";

function option(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  const [, value] = argv.splice(i, 2);
  if (!value || value.startsWith("--")) throw new Error(`${name} needs a value`);
  return value;
}

const livePort = (r: MachinesRecord, fromArchives: boolean): MachinesPort => {
  const chain = new WarrantClient(r.contract, r.deployedLedger);
  return {
    guardians: () => chain.guardians(),
    warrant: (id) => chain.warrant(id),
    tx: async (hash) => {
      if (fromArchives) return null;
      const t = await rpcServer().getTransaction(hash);
      return t.status === "SUCCESS" ? { ...describeEnvelope(t.envelopeXdr), ledger: t.ledger } : null;
    },
    history: (txs) => checkHistory(txs),
  };
};

async function check(argv: string[]): Promise<number> {
  const expect = option(argv, "--expect");
  const flag = (name: string): boolean => {
    const i = argv.indexOf(name);
    if (i >= 0) argv.splice(i, 1);
    return i >= 0;
  };
  const [history, offline] = [flag("--history"), flag("--offline")];
  if (offline && (history || expect !== undefined)) throw new Error("--offline reads only the record: use it without --history and --expect");
  const path = argv[0] ? resolve(argv[0]) : machinesRecordPath();
  if (argv.length > 1) throw new Error(`unexpected argument ${argv[1]}`);
  if (!existsSync(path)) throw new Error(`no record at ${path}`);
  const r = readMachinesRecord(path);
  stdout(offline ? bold("Three machines: the record alone") + dim(" (no network)") : bold("Three machines: the record against the testnet") + dim(" (read-only)"));
  stdout(`  contract ${r.contract}; ${r.machines.run.url ?? "four processes on one computer, no GitHub run"}`);
  const lines = offline ? machinesRecordChecks(r) : await checkMachines(r, livePort(r, history), expect === undefined ? undefined : parseExpected(expect));
  for (const l of lines) stdout(checkLine(l));
  for (const s of NOT_SHOWN) stdout(dim(`  ${s}`));
  const count = (v: string) => lines.filter((l) => l.verdict === v).length;
  const skipped = count("unchecked");
  stdout(`${lines.length} facts checked: ${count("ok")} ok, 0 warnings, ${count("fail")} failed${skipped ? `; ${skipped} NOT checked` : ""}`);
  return exitCode(lines);
}

async function role(name: string, argv: string[]): Promise<number> {
  const env = process.env;
  const run = { repository: env.GITHUB_REPOSITORY ?? "", runId: env.GITHUB_RUN_ID ?? "", attempt: env.GITHUB_RUN_ATTEMPT ?? "" };
  const say = (text: string) => text.split("\n").forEach(stdout);
  const out = recordPlace(option(argv, "--out") ?? "machines-testnet.json");
  const index = Number(argv[0]);
  if (name === "guardian" && ![1, 2, 3].includes(index)) throw new Error("guardian needs its number: 1, 2 or 3");
  const m: Machine = machine(run, say);
  try {
    if (name === "guardian") await guardianRole(m, index);
    else await coordinatorRole(m, { out, url: env.GITHUB_SERVER_URL ? `${env.GITHUB_SERVER_URL}/${run.repository}/actions/runs/${run.runId}/attempts/${run.attempt}` : null, commit: env.GITHUB_SHA ?? "local" });
    return 0;
  } catch (err) {
    const why = errorMessage(err);
    say("");
    say(`STOPPED: ${why}`);
    say(ADVICE);
    if (env.GITHUB_ACTIONS) say(`::error title=${name}${name === "guardian" ? ` ${index}` : ""} stopped::${plain(`${why}. ${ADVICE}`, 500)}`);
    await m.onFailure?.(why).catch((e: unknown) => say(`the other machines could not be told: ${errorMessage(e)}`));
    return 1;
  } finally {
    cleanUp(m);
  }
}

/** The four roles as four processes, each with its own folder, given nothing but the run's public name. */
async function local(argv: string[]): Promise<number> {
  const out = recordPlace(option(argv, "--out") ?? join(REPO_ROOT, ".state", "machines-local.json"));
  const env: NodeJS.ProcessEnv = { ...process.env, GITHUB_REPOSITORY: "local/warrant", GITHUB_RUN_ID: `local-${randomBytes(6).toString("hex")}`, GITHUB_RUN_ATTEMPT: "1" };
  for (const k of ["GITHUB_ACTIONS", "GITHUB_SERVER_URL", "GITHUB_OUTPUT", "GITHUB_STEP_SUMMARY"]) delete env[k];
  const start = (tag: string, args: string[]) =>
    new Promise<number>((done) => {
      const c = spawn(process.execPath, ["--import", "tsx", ...args], { cwd: REPO_ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
      for (const s of [c.stdout, c.stderr]) createInterface({ input: s }).on("line", (l) => stdout(`${new Date().toISOString().slice(11, 19)} ${tag} ${l}`));
      c.on("close", (code) => done(code ?? 1));
    });
  const me = fileURLToPath(import.meta.url);
  const codes = await Promise.all([...[1, 2, 3].map((i) => start(`g${i}`, [me, "guardian", String(i)])), start("co", [me, "coordinator", "--out", out])]);
  stdout(`exit codes: guardians ${codes.slice(0, 3).join(", ")}; coordinator ${codes[3]}`);
  if (codes.some((c) => c !== 0)) return 1;
  const verified = await start("verify", ["packages/tools/src/verify.ts", "--instance", out]);
  const checked = await start("check", [me, "check", out]);
  return verified || checked;
}

async function main(argv: string[]): Promise<number> {
  const [name = "check", ...rest] = argv;
  // Before a role starts: help, or a word it does not take, must not send anything.
  const out = { values: ["--out"] };
  const accepts: Record<string, Accepts> = { check: { flags: ["--history", "--offline"], values: ["--expect"], words: 1 }, local: out, coordinator: out, guardian: { ...out, words: 1 } };
  if (accepts[name]) commandLine(import.meta.url, "machines", accepts[name], rest);
  if (name === "check") return check(rest);
  if (name === "local") return local(rest);
  if (name === "guardian" || name === "coordinator") return role(name, rest);
  stdout(usage(import.meta.url, { flags: ["--history", "--offline"], values: ["--expect", "--out"] }));
  return name === "--help" || name === "-h" ? 0 : 2;
}

main(process.argv.slice(2)).then(
  // Idle connections must not keep a finished job open; what was printed goes out before.
  (code) => process.stdout.write("", () => process.exit(code)),
  (err: unknown) => {
    process.stderr.write(`error: ${errorMessage(err)}\n`, () => process.exit(2));
  },
);

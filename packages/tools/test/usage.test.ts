/**
 * Asking a command for help must never start it: each npm script that signs
 * and sends transactions answers --help and -h with what it does and exits 0,
 * refuses an option it does not know, and touches no network in either case.
 * The commands run as their own processes with the network cut (no-network.mjs).
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { parseCommandLine } from "../../cli/src/args.js";
import { parseArgs } from "../../guardian/src/args.js";
import { REPO_ROOT } from "../src/infra.js";

const scripts = (JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;

/** Scripts that can send transactions, with words that would start them (each is tried alone and followed by the option). */
const SENDERS: Record<string, string[][]> = {
  demo: [[], ["--fresh"]],
  "demo:joint": [[], ["--record"]],
  "demo:pop": [[]],
  attacks: [[], ["--record"]],
  "dkg-failures": [["complaint"], ["setup"], ["finish"]],
  "request-run": [[]],
  "checked-run": [[]],
  "no-admin-run": [[], ["setup"], ["renounce"], ["open"], ["finish"]],
  "example:records": [[]],
  machines: [["local"], ["guardian", "1"], ["coordinator"]],
  doctor: [["--fix"]],
  "gate:stack": [[]],
  "gate:flow": [[]],
  "gate:threshold": [[]],
  "gate:mixed": [[]],
  "gate:bench": [[]],
  "gate:warrant": [[]],
  "gate:proof-costs": [[]],
  "gate:cycle": [[]],
};
/** People's commands, with subcommands: their parsers are tested below. */
const COMMANDS = ["guardian", "authority", "cosign", "operator"];
/** They read, build or test; test:e2e runs the test files it names. */
const NO_TRANSACTIONS = /^(test(:.+)?|coverage|typecheck|verify|tamper|holder|guardian-proofs|check-mainnet|inspect|judge|costs|report|archive|site:.+|prior-work-.+|market-reads|gate:mainnet)$/;

interface Ran {
  code: number | null;
  out: string;
  err: string;
  left: string[];
}

async function runScript(name: string, args: string[]): Promise<Ran> {
  const file = /^tsx (\S+)$/.exec(scripts[name]!)?.[1];
  assert.ok(file, `${name} is one tsx command`);
  const dir = mkdtempSync(join(tmpdir(), "warrant-usage-"));
  const guard = pathToFileURL(join(REPO_ROOT, "packages/tools/test/no-network.mjs")).href;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_OPTIONS: `--import=${guard}`,
    WARRANT_KEYSTORE: "off",
    WARRANT_HOME: join(dir, "home"),
    WARRANT_DEMO_DIR: join(dir, "demo"),
    WARRANT_RUN_DIR: join(dir, "run"),
    GITHUB_REPOSITORY: "local/usage",
    GITHUB_RUN_ID: "usage",
    GITHUB_RUN_ATTEMPT: "1",
    TMPDIR: dir,
    TEMP: dir,
    TMP: dir,
  };
  delete env.NODE_TEST_CONTEXT;
  try {
    return await new Promise<Ran>((done, fail) => {
      const c = spawn(process.execPath, ["--import", "tsx", join(REPO_ROOT, file), ...args], { cwd: REPO_ROOT, env, stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 });
      const got = { out: "", err: "" };
      c.stdout.on("data", (b: Buffer) => (got.out += b.toString()));
      c.stderr.on("data", (b: Buffer) => (got.err += b.toString()));
      c.on("error", fail);
      // tsx keeps its cache in the temporary folder.
      c.on("close", (code) => done({ code, ...got, left: readdirSync(dir).filter((f) => !f.startsWith("tsx")) }));
    });
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** Every script with every way of starting it, a few at a time; the failures of all of them together. */
async function every(option: string, check: (r: Ran, name: string) => void): Promise<void> {
  const jobs = Object.entries(SENDERS).flatMap(([name, ways]) => ways.map((w) => [name, [...w, option]] as [string, string[]]));
  const failures: string[] = [];
  const worker = async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) {
      const [name, args] = j;
      const r = await runScript(name, args);
      try {
        assert.doesNotMatch(r.err, /NETWORK/, "it reached for the network");
        assert.deepEqual(r.left, [], "it left files behind");
        check(r, name);
      } catch (e) {
        failures.push(`npm run ${name} -- ${args.join(" ")}: ${(e as Error).message.split("\n")[0]} (exit ${r.code}; ${(r.err || r.out).trim().split("\n")[0]?.slice(0, 160)})`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, availableParallelism()) }, worker));
  assert.deepEqual(failures.sort(), []);
}

test("every npm script is known here as one that sends transactions or one that does not", () => {
  const unknown = Object.keys(scripts).filter((s) => !(s in SENDERS) && !COMMANDS.includes(s) && !NO_TRANSACTIONS.test(s));
  assert.deepEqual(unknown, [], "say in this test whether the new script sends transactions, and make it answer --help");
});

for (const option of ["--help", "-h"]) {
  test(`${option} on a script that sends transactions says what it does and starts nothing`, async () => {
    await every(option, (r, name) => {
      assert.equal(r.code, 0, "exit code");
      assert.match(r.out, /testnet/i, "it says where it runs");
      assert.match(r.out, /--help/, "it lists its options");
      if (["checked-run", "request-run", "no-admin-run"].includes(name)) assert.match(r.out, /about 2\d\s+minutes/, "it says how long it takes");
    });
  });
}

test("an option a sending script does not know is refused with a clear error, and starts nothing", async () => {
  await every("--no-such-option", (r) => {
    assert.ok(r.code !== 0 && r.code !== null, "exit code");
    assert.match(r.err, /unknown option.*--no-such-option.*--help/, "it names the option and where the help is");
    assert.doesNotMatch(r.err, /\n\s+at /, "no stack trace");
  });
});

test("the people's commands: help after a subcommand is help, never the subcommand", () => {
  for (const h of ["--help", "-h"]) {
    for (const c of ["register", "open", "publish", "bind", "deploy", "finalize-key", "grant", "renounce", "init"]) assert.equal(parseCommandLine([c, h]).command, "help", `${c} ${h}`);
    assert.equal(parseCommandLine(["flag-late", "3", h]).command, "help");
    for (const c of ["next", "init", "status"]) assert.deepEqual(parseArgs([c, h]), { command: "help" }, `guardian ${c} ${h}`);
    assert.deepEqual(parseArgs(["approve", "3", h]), { command: "help" });
  }
  assert.equal(parseCommandLine(["init", "--label", "-h"]).opts.label?.[0], "-h", "an option's value is a value");
});

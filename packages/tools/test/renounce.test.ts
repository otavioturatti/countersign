/**
 * npm run operator -- grant and renounce (packages/cli/src/renounce.ts): the
 * quorum's contract is made a manager of its registry, and then the
 * operator's own manager role and the registry's admin are given up, for
 * good. No network: the registry is a fake one that keeps its roles.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { Keypair, type xdr } from "@stellar/stellar-sdk";

import { grant, planRenounce, readTarget, renounce, renounceSummary, type RenouncePort, type Target } from "../../cli/src/renounce.js";
import { REPO_ROOT } from "../src/infra.js";
import { REGISTRY_BUILDS, type HolderContract } from "../src/registry-access.js";

const wasmOfBuild = (name: string) => Object.keys(REGISTRY_BUILDS).find((k) => REGISTRY_BUILDS[k] === name)!;
const BUILD = "ab".repeat(32);
const BUILDS = new Set([BUILD]);
const [QUORUM, REGISTRY, OTHER] = ["CQUORUM", "CREGISTRY", "COTHER"];
const [OPERATOR, SECOND] = ["GOPERATOR", "GSECOND"];
const KEY = "11".repeat(64);

interface World {
  build: string;
  admin: string | null;
  managers: string[];
  groupKey: string | null;
  registryKey: string | null;
  contracts: Record<string, HolderContract>;
  sent: string[];
  /** Reads that still answer with the roles of before the last transaction. */
  lag: number;
  /** Runs before a transaction is taken: throw for a refusal. */
  onSend?: (what: string, w: World) => void;
}

const world = (o: Partial<World> = {}): World => ({
  build: wasmOfBuild("v0.8.0"),
  admin: OPERATOR,
  managers: [OPERATOR, QUORUM],
  groupKey: KEY,
  registryKey: KEY,
  contracts: { [QUORUM]: { wasm: BUILD, registry: REGISTRY, auditorId: 0 } },
  sent: [],
  lag: 0,
  ...o,
});

function port(w: World): RenouncePort {
  let old: { admin: string | null; managers: string[] } | null = null;
  let left = 0;
  const seen = () => (old && left > 0 ? old : w);
  const send = async (what: string, change: () => void) => {
    w.onSend?.(what, w);
    old = { admin: w.admin, managers: [...w.managers] };
    left = w.lag;
    w.sent.push(what);
    change();
    return `tx-${w.sent.length}`;
  };
  return {
    call: async (_c, fn, args) => {
      const role = () => (args[0] as xdr.ScVal).sym().toString();
      if (fn === "get_admin") {
        const v = seen().admin;
        left -= 1;
        return v;
      }
      if (fn === "get_role_admin") return undefined;
      if (fn === "get_role_member_count") return role() === "manager" ? seen().managers.length : 0;
      if (fn === "get_role_member") return seen().managers[args[1]!.u32()];
      if (fn === "get_auditor") return QUORUM;
      throw new Error(`unexpected ${fn}`);
    },
    contract: async (id) => (id === REGISTRY ? { wasm: w.build, registry: null, auditorId: null } : (w.contracts[id] ?? { wasm: null, registry: null, auditorId: null })),
    groupKey: async () => w.groupKey,
    registryKey: async () => w.registryKey,
    grantManager: (to) => send(`grant ${to}`, () => w.managers.push(to)),
    renounceManager: () => send("renounce manager", () => (w.managers = w.managers.filter((m) => m !== OPERATOR))),
    renounceAdmin: () => send("renounce admin", () => (w.admin = null)),
    pause: async () => undefined,
  };
}

const plan = async (w: World, operator = OPERATOR) => planRenounce(await readTarget(QUORUM, port(w)), operator, BUILDS);
const run = async (w: World, confirm?: string, out: string[] = []) => renounce(QUORUM, OPERATOR, BUILDS, confirm, port(w), (l) => out.push(l));

test("renounce: without the code nothing is sent; with it, the manager role goes, then the admin, and nobody but the contract is left", async () => {
  const w = world();
  const out: string[] = [];
  assert.equal(await run(w, undefined, out), "shown");
  assert.deepEqual(w.sent, []);
  const text = out.join("\n");
  const code = /npm run operator -- renounce --confirm ([0-9a-f]{8})/.exec(text)?.[1];
  assert.ok(code, text);
  assert.match(text, /CANNOT be undone/);
  assert.match(text, /renounce_role\(manager\)[\s\S]*renounce_admin/);
  for (const name of [REGISTRY, QUORUM, OPERATOR]) assert.ok(text.includes(name), name);

  const done: string[] = [];
  assert.equal(await run(w, code, done), "renounced");
  assert.deepEqual(w.sent, ["renounce manager", "renounce admin"]);
  assert.deepEqual([w.admin, w.managers], [null, [QUORUM]]);
  assert.match(done.join("\n"), /nobody but the quorum's contract can replace the registry's key of auditor id 0/);
  assert.match(done.join("\n"), /tx-1[\s\S]*tx-2/);

  // Run again: nothing is left to do, and it says so without a code.
  const again: string[] = [];
  assert.equal(await run(w, undefined, again), "nothing-left");
  assert.equal(w.sent.length, 2);
  assert.match(again.join("\n"), /nothing to renounce/);
});

test("renounce refuses while the contract is not a manager: the registry would be left with nobody who can write the key", async () => {
  await assert.rejects(plan(world({ managers: [OPERATOR] })), /is not a manager.*npm run operator -- grant/s);
  const w = world({ managers: [OPERATOR] });
  await assert.rejects(run(w, "00000000"), /is not a manager/);
  assert.deepEqual(w.sent, []);
});

test("renounce refuses what would not end with the contract alone, or could not be judged", async () => {
  await assert.rejects(plan(world({ managers: [OPERATOR, QUORUM, SECOND] })), /GSECOND can still replace/);
  await assert.rejects(plan(world({ managers: [OPERATOR, QUORUM, OTHER] })), /COTHER/);
  await assert.rejects(plan(world({ admin: SECOND })), /GSECOND can still replace/, "another account is the admin");
  await assert.rejects(plan(world(), SECOND), /GOPERATOR can still replace/, "this operator holds nothing");
  await assert.rejects(plan(world({ build: "ee".repeat(32) })), /not a build whose roles are known/);
  await assert.rejects(plan(world({ build: wasmOfBuild("#983") })), /#983.*bound/s);
  await assert.rejects(plan(world({ contracts: { [QUORUM]: { wasm: "cd".repeat(32), registry: REGISTRY, auditorId: 0 } } })), /not a build pinned by this repository/);
});

test("renounce refuses before the guardians' key is the registry's key: until then the operator may still be needed", async () => {
  await assert.rejects(plan(world({ groupKey: null, registryKey: null })), /the guardians have not made the key yet/);
  await assert.rejects(plan(world({ registryKey: null })), /finalize-key/);
  await assert.rejects(plan(world({ registryKey: "22".repeat(64) })), /finalize-key/);
});

test("renounce: a code of another state is refused and sends nothing", async () => {
  const w = world();
  const { code } = await plan(w);
  await assert.rejects(run(w, code === "00000000" ? "00000001" : "00000000"), /is not the code/);
  assert.notEqual((await plan(world({ managers: [QUORUM] }))).code, code, "the steps are in the code");
  assert.notEqual((await plan(world({ groupKey: "33".repeat(64), registryKey: "33".repeat(64) }))).code, code, "the key is in the code");
  assert.deepEqual(w.sent, []);
});

test("renounce: stopped between the two, it goes on with the admin alone, under a code of its own", async () => {
  const w = world({
    onSend: (what) => {
      if (what === "renounce admin") throw new Error("fetch failed");
    },
  });
  await assert.rejects(run(w, (await plan(w)).code), /fetch failed/);
  assert.deepEqual([w.admin, w.managers], [OPERATOR, [QUORUM]]);
  delete w.onSend;
  const p = await plan(w);
  assert.deepEqual(p.steps, ["admin"]);
  assert.equal(await run(w, p.code), "renounced");
  assert.equal(w.admin, null);
});

test("renounce waits for the RPC to show each step, and does not give up the admin when the first one did not take", async () => {
  const slow = world({ lag: 3 });
  assert.equal(await run(slow, (await plan(slow)).code), "renounced");
  const never = world({ lag: 1_000 });
  await assert.rejects(run(never, (await plan(never)).code), /the registry does not show/);
  assert.deepEqual(never.sent, ["renounce manager"]);
});

test("renounce fails out loud when the end is not the one it announced", async () => {
  const w = world({
    onSend: (what, x) => {
      if (what === "renounce admin") x.managers.push(SECOND);
    },
  });
  await assert.rejects(run(w, (await plan(w)).code), /GSECOND can still replace/);
  const rotated = world({
    onSend: (what, x) => {
      if (what === "renounce admin") x.registryKey = "22".repeat(64);
    },
  });
  await assert.rejects(run(rotated, (await plan(rotated)).code), /is NOT the guardians' key/);
});

test("the summary says what is given up for good", async () => {
  const text = renounceSummary(await plan(world())).join("\n");
  assert.match(text, /no other auditor id can ever get a key/);
  assert.match(text, /no later build of the contract/);
});

test("grant: makes the contract a manager and checks that the registry shows it; twice is once", async () => {
  const w = world({ managers: [OPERATOR], lag: 2 });
  const out: string[] = [];
  assert.equal(await grant(QUORUM, OPERATOR, BUILDS, port(w), (l) => out.push(l)), true);
  assert.deepEqual([w.sent, w.managers], [[`grant ${QUORUM}`], [OPERATOR, QUORUM]]);
  assert.equal(await grant(QUORUM, OPERATOR, BUILDS, port(w), (l) => out.push(l)), false);
  assert.equal(w.sent.length, 1);
  assert.match(out.join("\n"), /already a manager/);
  await assert.rejects(grant(QUORUM, SECOND, BUILDS, port(world({ managers: [OPERATOR] })), () => {}), /GSECOND is not the registry's admin \(GOPERATOR\)/);
  await assert.rejects(grant(QUORUM, OPERATOR, BUILDS, port(world({ managers: [], contracts: { [QUORUM]: { wasm: "cd".repeat(32), registry: REGISTRY, auditorId: 0 } } })), () => {}), /not a build pinned/);
  await assert.rejects(grant(QUORUM, OPERATOR, BUILDS, port(world({ managers: [], lag: 1_000 })), () => {}), /the registry does not show/);
});

test("the contract's own configuration says which registry and which auditor id", async () => {
  const t: Target = await readTarget(QUORUM, port(world()));
  assert.deepEqual([t.access.registry, t.access.auditorId], [REGISTRY, 0]);
  await assert.rejects(readTarget(OTHER, port(world())), /could not be read/);
});

test("the command line: help and a mistyped option reach no network and send nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "warrant-renounce-"));
  const guard = pathToFileURL(join(REPO_ROOT, "packages/tools/test/no-network.mjs")).href;
  const operator = (...args: string[]) => {
    const r = spawnSync(process.execPath, ["--import", "tsx", join(REPO_ROOT, "packages/cli/src/operator.ts"), ...args], { cwd: REPO_ROOT, encoding: "utf8", env: { ...process.env, NODE_OPTIONS: `--import=${guard}`, WARRANT_HOME: dir, WARRANT_KEYSTORE: "off" } });
    assert.doesNotMatch(r.stderr, /NETWORK/, args.join(" "));
    return r;
  };
  try {
    for (const c of ["renounce", "grant"]) {
      for (const h of ["--help", "-h"]) {
        const help = operator(c, h);
        assert.equal(help.status, 0);
        assert.match(help.stdout, /operator -- renounce \[--confirm <code>\]/);
      }
      assert.match(operator(c, "--yes").stderr, /--yes/);
      assert.match(operator(c, "now").stderr, /unexpected argument now/);
    }
    assert.match(operator("renounce", "--confirm", "xyz").stderr, /8 characters/);
    assert.match(operator("grant", "--confirm", "00000000").stderr, /unknown option --confirm/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the command itself: renounce without the code only reads; the code it shows is what makes it send", () => {
  const dir = mkdtempSync(join(tmpdir(), "warrant-renounce-"));
  const preload = (f: string) => `--import=${pathToFileURL(join(REPO_ROOT, "packages/tools/test", f)).href}`;
  const path = join(REPO_ROOT, "reference/no-admin.json");
  const file = JSON.parse(readFileSync(path, "utf8")) as { contract: string; registry: string; wasmSha256: string };
  const key = (JSON.parse(readFileSync(join(REPO_ROOT, "reference/no-admin-snapshot.json"), "utf8")) as { groupKey: { key: string; verification: string[] } }).groupKey;
  // The recorded instance as it was between the key ceremony and the renunciation, with an operator made here.
  const kp = Keypair.random();
  writeFileSync(join(dir, "operator.json"), JSON.stringify({ version: 1, stellarSecret: kp.secret(), createdAt: "2026-12-28T00:00:00Z" }), { mode: 0o600 });
  const REGISTRY_WORLD = JSON.stringify({ operator: kp.publicKey(), contract: file.contract, registry: file.registry, wasm: file.wasmSha256, registryWasm: wasmOfBuild("v0.8.0"), key: key.key, verification: key.verification });
  const command = (...args: string[]) => {
    const r = spawnSync(process.execPath, ["--import", "tsx", join(REPO_ROOT, "packages/cli/src/operator.ts"), "renounce", ...args], { cwd: REPO_ROOT, encoding: "utf8", env: { ...process.env, NODE_OPTIONS: `${preload("no-network.mjs")} ${preload("registry-rpc.mjs")}`, WARRANT_HOME: dir, WARRANT_KEYSTORE: "off", WARRANT_INSTANCE: path, REGISTRY_WORLD } });
    assert.doesNotMatch(r.stderr, /NETWORK/);
    return { ...r, methods: new Set([...r.stderr.matchAll(/^RPC: (\w+)/gm)].map((m) => m[1]!)) };
  };
  try {
    const shown = command();
    assert.equal(shown.status, 0, shown.stderr);
    assert.match(shown.stdout, /CANNOT be undone by anyone[\s\S]*Nothing was sent/);
    assert.deepEqual([...shown.methods].sort(), ["getLedgerEntries", "simulateTransaction"], "reads, and nothing else");
    const code = /--confirm ([0-9a-f]{8})/.exec(shown.stdout)![1]!;
    const other = command("--confirm", code === "00000000" ? "00000001" : "00000000");
    assert.match(other.stderr, /is not the code of what the registry shows now/);
    assert.deepEqual([...other.methods].sort(), ["getLedgerEntries", "simulateTransaction"]);
    // The same command with the code does reach for a transaction: the reads above would have shown one.
    const confirmed = command("--confirm", code);
    assert.equal(confirmed.status, 98, confirmed.stderr);
    assert.ok(confirmed.methods.has("getAccount"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

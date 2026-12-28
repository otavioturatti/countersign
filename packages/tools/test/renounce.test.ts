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

import { grant, namedInstance, planRenounce, readTarget, renounce, renounceSummary, type RenouncePort, type Target } from "../../cli/src/renounce.js";
import { REPO_ROOT } from "../src/infra.js";
import { REGISTRY_BUILDS, type HolderContract } from "../src/registry-access.js";

const wasmOfBuild = (name: string) => Object.keys(REGISTRY_BUILDS).find((k) => REGISTRY_BUILDS[k] === name)!;
const BUILD = "ab".repeat(32);
const BUILDS = new Set([BUILD]);
const [QUORUM, REGISTRY, OTHER] = ["CQUORUM", "CREGISTRY", "COTHER"];
const [OPERATOR, SECOND] = ["GOPERATOR", "GSECOND"];
const KEY = "11".repeat(64);
const WHERE = { file: "mine.json", reference: false, of: null, option: "" };

interface World {
  build: string;
  admin: string | null;
  managers: string[];
  groupKey: string | null;
  registryKey: string | null;
  contracts: Record<string, HolderContract>;
  /** Role to the role that administers it (set_role_admin), and the holders of roles other than manager. */
  over: Record<string, string>;
  holders: Record<string, string[]>;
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
  over: {},
  holders: {},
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
      if (fn === "get_role_admin") return w.over[role()];
      if (fn === "get_role_member_count") return role() === "manager" ? seen().managers.length : (w.holders[role()] ?? []).length;
      if (fn === "get_role_member") return (role() === "manager" ? seen().managers : w.holders[role()]!)[args[1]!.u32()];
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
const run = async (w: World, confirm?: string, out: string[] = []) => renounce(QUORUM, OPERATOR, BUILDS, confirm, WHERE, port(w), (l) => out.push(l));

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

test("renounce refuses while a role is set over manager, held or not: the chain above it outlives the admin", async () => {
  for (const holders of [{ b: [SECOND] }, { a: [SECOND] }, {}] as Record<string, string[]>[]) {
    const w = world({ over: { manager: "a", a: "b" }, holders });
    await assert.rejects(plan(w), /would not be enough, so nothing is sent: .*the role a grant the manager role \(set_role_admin\)/s);
    await assert.rejects(run(w, "00000000"), /set_role_admin/);
    assert.deepEqual(w.sent, []);
  }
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
  const old = (await plan(w)).code;
  await assert.rejects(run(w, old), /fetch failed\. Run npm run operator -- renounce without --confirm.*use the new code/);
  assert.deepEqual([w.admin, w.managers], [OPERATOR, [QUORUM]]);
  delete w.onSend;
  const p = await plan(w);
  assert.deepEqual(p.steps, ["admin"]);
  await assert.rejects(run(w, old), /is not the code/, "the same command again is refused: the message must not ask for it");
  assert.equal(await run(w, p.code), "renounced");
  assert.equal(w.admin, null);
});

test("renounce waits for the RPC to show each step, and does not give up the admin when the first one did not take", async () => {
  const slow = world({ lag: 3 });
  assert.equal(await run(slow, (await plan(slow)).code), "renounced");
  const never = world({ lag: 1_000 });
  await assert.rejects(run(never, (await plan(never)).code), (e: Error) => /the registry does not show/.test(e.message) && /without --confirm.*use the new code it shows/.test(e.message) && !/same command/.test(e.message));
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
  const text = renounceSummary(await plan(world()), WHERE).join("\n");
  assert.match(text, /no other auditor id can ever get a key/);
  assert.match(text, /no later build of the contract/);
});

test("the summary names the instance file, says when it is the reference one, and counts the registry's other managers", async () => {
  const other = { wasm: BUILD, registry: REGISTRY, auditorId: 3 };
  const w = world({ managers: [OPERATOR, QUORUM, OTHER, "COTHER2"], contracts: { [QUORUM]: { ...other, auditorId: 0 }, [OTHER]: other, COTHER2: { ...other, auditorId: 4 } } });
  const text = renounceSummary(await plan(w), { file: "reference/testnet.json", reference: true, of: { contract: QUORUM, registry: REGISTRY, auditorId: 0 }, option: "" }).join("\n");
  assert.match(text, /instance +reference\/testnet\.json: this is the REFERENCE instance/);
  assert.match(text, /auditor id 0/);
  assert.match(text, /2 other contracts are managers of this registry, of auditor ids 3, 4:/);
  assert.match(text, /for the WHOLE REGISTRY, not for auditor id 0 alone: every contract and every auditor id/);
  assert.match(text, /registry +CREGISTRY: this is the registry of the REFERENCE instance/);
  assert.match(text, /no other auditor id can ever get a key in this registry, except from the contracts above that stay managers/);
  // Another contract on the reference instance's registry: renouncing there takes the reference's admin away all the same.
  const beside = renounceSummary(await plan(w), { file: "old.json", reference: false, of: { contract: "CREFERENCE", registry: REGISTRY, auditorId: 21 }, option: "" }).join("\n");
  assert.match(beside, /registry +CREGISTRY: this is the registry of the REFERENCE instance .*contract CREFERENCE, auditor id 21/);
  assert.match(beside, /WHOLE REGISTRY.*and so is the REFERENCE instance/);
  const apart = renounceSummary(await plan(w), { file: "old.json", reference: false, of: { contract: "CREFERENCE", registry: "CANOTHER", auditorId: 21 }, option: "" }).join("\n");
  assert.doesNotMatch(apart, /REFERENCE/);
  const own = renounceSummary(await plan(world()), WHERE).join("\n");
  assert.match(own, /instance +mine\.json$/m);
  assert.match(own, /no other contract is a manager/);
});

test("grant and renounce have no default instance; the reference one is recognised under any file name", () => {
  const dir = mkdtempSync(join(tmpdir(), "warrant-where-"));
  const p = (command: string, instance?: string) => ({ command, opts: instance ? { instance: [instance] } : {}, args: [], flags: new Set<string>() }) as unknown as Parameters<typeof namedInstance>[0];
  try {
    for (const c of ["grant", "renounce"]) assert.throws(() => namedInstance(p(c), {}, REPO_ROOT), new RegExp(`${c} needs the instance named.*--instance <file> or WARRANT_INSTANCE`));
    const copy = join(dir, "a copy.json");
    writeFileSync(copy, readFileSync(join(REPO_ROOT, "reference/testnet.json")));
    const { contract, registry, auditorId } = JSON.parse(readFileSync(copy, "utf8")) as { contract: string; registry: string; auditorId: number };
    const of = { contract, registry, auditorId };
    assert.deepEqual(namedInstance(p("renounce"), { WARRANT_INSTANCE: copy }, REPO_ROOT).where, { file: copy, reference: true, of, option: "" });
    assert.deepEqual(namedInstance(p("renounce", copy), { WARRANT_INSTANCE: "elsewhere.json" }, REPO_ROOT).where, { file: copy, reference: true, of, option: ` --instance "${copy}"` });
    assert.equal(namedInstance(p("renounce", join(REPO_ROOT, "reference/no-admin.json")), {}, REPO_ROOT).where.reference, false);
    assert.throws(() => namedInstance(p("renounce", join(dir, "none.json")), {}, REPO_ROOT), /there is no instance file/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("grant: makes the contract a manager and checks that the registry shows it; twice is once", async () => {
  const w = world({ managers: [OPERATOR], lag: 2 });
  const out: string[] = [];
  assert.equal(await grant(QUORUM, OPERATOR, BUILDS, WHERE, port(w), (l) => out.push(l)), true);
  assert.deepEqual([w.sent, w.managers], [[`grant ${QUORUM}`], [OPERATOR, QUORUM]]);
  assert.equal(await grant(QUORUM, OPERATOR, BUILDS, WHERE, port(w), (l) => out.push(l)), false);
  assert.equal(w.sent.length, 1);
  assert.match(out.join("\n"), /already a manager/);
  await assert.rejects(grant(QUORUM, SECOND, BUILDS, WHERE, port(world({ managers: [OPERATOR] })), () => {}), /GSECOND is not the registry's admin \(GOPERATOR\)/);
  await assert.rejects(grant(QUORUM, OPERATOR, BUILDS, WHERE, port(world({ managers: [], contracts: { [QUORUM]: { wasm: "cd".repeat(32), registry: REGISTRY, auditorId: 0 } } })), () => {}), /not a build pinned/);
  await assert.rejects(grant(QUORUM, OPERATOR, BUILDS, WHERE, port(world({ managers: [], lag: 1_000 })), () => {}), /the registry does not show/);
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
    const r = spawnSync(process.execPath, ["--import", "tsx", join(REPO_ROOT, "packages/cli/src/operator.ts"), ...args], { cwd: REPO_ROOT, encoding: "utf8", env: { ...process.env, NODE_OPTIONS: `--import=${guard}`, WARRANT_HOME: dir, WARRANT_KEYSTORE: "off", WARRANT_INSTANCE: "" } });
    assert.doesNotMatch(r.stderr, /NETWORK/, args.join(" "));
    return r;
  };
  try {
    for (const c of ["renounce", "grant"]) {
      for (const h of ["--help", "-h"]) {
        const help = operator(c, h);
        assert.equal(help.status, 0);
        assert.match(help.stdout, /operator -- renounce \[--confirm <code>\] \[--instance <file>\]/);
      }
      assert.match(operator(c, "--yes").stderr, /--yes/);
      // Without an instance named it stops there: it does not fall back on the reference one.
      const bare = operator(c);
      assert.equal(bare.status, 1);
      assert.match(bare.stderr, /needs the instance named/);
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
    assert.match(shown.stdout, /instance .*no-admin\.json/);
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

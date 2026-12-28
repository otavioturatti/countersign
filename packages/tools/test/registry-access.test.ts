/**
 * Who can still replace the key an auditor registry holds for an instance
 * (src/registry-access.ts), and what npm run verify says of it. No network:
 * the registry is a fake one.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { SimulationError } from "@warrant/chain";
import type { xdr } from "@stellar/stellar-sdk";

import { REPO_ROOT } from "../src/infra.js";
import { REGISTRY_BUILDS, readAccessOf, readRegistryAccess, registryAccessLines, registryLines, type HolderContract, type RegistryAccess, type RegistryPort } from "../src/registry-access.js";
import { INCOMPLETE, parseVerifyArgs, runVerify, type VerifyDeps } from "../src/verify.js";
import { quorumOnly, scenario } from "./helpers.js";

const wasmOfBuild = (name: string) => Object.keys(REGISTRY_BUILDS).find((k) => REGISTRY_BUILDS[k] === name)!;
const WARRANT = "ab".repeat(32);
const BUILDS = new Set([WARRANT]);
const [QUORUM, REGISTRY, OTHER, STRANGE] = ["CQUORUM", "CREGISTRY", "COTHER", "CSTRANGE"];
const [ISSUER, SECOND] = ["GISSUER", "GSECOND"];

interface World {
  build?: string;
  admin?: string | null;
  roles?: Record<string, string[]>;
  over?: string | null;
  bound?: string | Error;
  contracts?: Record<string, HolderContract>;
}

function port(w: World): RegistryPort {
  const text = (v: xdr.ScVal) => v.sym().toString();
  return {
    call: async (contract, fn, args) => {
      assert.equal(contract, REGISTRY);
      if (fn === "get_admin") return w.admin ?? null;
      if (fn === "get_role_admin") return w.over ?? undefined;
      if (fn === "get_role_member_count") return (w.roles?.[text(args[0]!)] ?? []).length;
      if (fn === "get_role_member") return w.roles![text(args[0]!)]![args[1]!.u32()];
      if (fn === "get_auditor") {
        assert.equal(w.build, wasmOfBuild("#983"), "only the #983 registry has get_auditor");
        if (w.bound instanceof Error) throw w.bound;
        return w.bound;
      }
      throw new Error(`unexpected ${fn}`);
    },
    contract: async (id) => {
      if (id === REGISTRY) return { wasm: w.build ?? wasmOfBuild("v0.8.0"), registry: null, auditorId: null };
      if (id === QUORUM) return { wasm: WARRANT, registry: REGISTRY, auditorId: 21 };
      return w.contracts?.[id] ?? { wasm: null, registry: null, auditorId: null };
    },
  };
}
const lines = async (w: World) => registryAccessLines(await readRegistryAccess(REGISTRY, 21, port(w)), QUORUM, BUILDS);
const verdicts = async (w: World) => (await lines(w)).map((l) => l.verdict);

test("registry: an account that kept the admin or the manager role is a warning that names it and what it can do", async () => {
  const both = await lines({ admin: ISSUER, roles: { manager: [ISSUER, QUORUM] } });
  assert.deepEqual(both.map((l) => l.verdict), ["warn"]);
  assert.match(both[0]!.text, /GISSUER can still replace the registry's key of auditor id 21 without the quorum: it is the registry's admin, which grants the manager role and a manager/);
  assert.deepEqual(await verdicts({ admin: ISSUER, roles: { manager: [QUORUM] } }), ["warn"], "the admin alone grants itself the role");
  assert.deepEqual(await verdicts({ admin: null, roles: { manager: [QUORUM, ISSUER, SECOND] } }), ["warn", "warn"], "a manager stays one after the admin renounced");
  const granted = await lines({ admin: null, over: "operator", roles: { manager: [QUORUM], operator: [SECOND] } });
  assert.deepEqual(granted.map((l) => l.verdict), ["warn", "warn"]);
  assert.match(granted[0]!.text, /GSECOND.*role that grants manager/);
});

test("registry: a role set over manager is a warning even with no holder: whoever administers that role climbs to manager", async () => {
  // set_role_admin(manager, a), set_role_admin(a, b), b granted to an account: a is empty, and the account can give itself a, then manager.
  const l = await lines({ admin: null, over: "a", roles: { manager: [QUORUM], a: [], b: [SECOND] } });
  assert.deepEqual(l.map((x) => x.verdict), ["warn"], l.map((x) => x.text).join("\n"));
  assert.match(l[0]!.text, /holders of the role a grant the manager role \(set_role_admin\).*without the quorum/);
  const { roleAdmin: _r, ...old } = await readRegistryAccess(REGISTRY, 21, port({ admin: null, roles: { manager: [QUORUM] } }));
  assert.deepEqual(registryAccessLines(old, QUORUM, BUILDS).map((x) => x.verdict), ["unchecked"], "a record that does not say is not a clean one");
});

test("registry: nobody left but the quorum's contract is an ok", async () => {
  const l = await lines({ admin: null, roles: { manager: [QUORUM] } });
  assert.deepEqual(l.map((x) => x.verdict), ["ok"]);
  assert.match(l[0]!.text, /nobody but the quorum's contract/);
});

test("registry: another contract with the role is judged by its code and its own auditor id", async () => {
  const w = (c: HolderContract): World => ({ admin: null, roles: { manager: [QUORUM, OTHER] }, contracts: { [OTHER]: c } });
  const own = await lines(w({ wasm: WARRANT, registry: REGISTRY, auditorId: 3 }));
  assert.deepEqual(own.map((l) => l.verdict), ["ok", "info"]);
  assert.match(own[1]!.text, /writes only its own auditor id \(3\)/);
  assert.deepEqual(await verdicts(w({ wasm: WARRANT, registry: REGISTRY, auditorId: 21 })), ["warn"], "the same auditor id: it writes this key");
  assert.deepEqual(await verdicts(w({ wasm: "cd".repeat(32), registry: REGISTRY, auditorId: 3 })), ["warn"], "code not known here, whatever it says of itself");
  assert.deepEqual(await verdicts(w({ wasm: WARRANT, registry: null, auditorId: null })), ["warn"]);
  assert.match((await lines({ admin: STRANGE, roles: { manager: [QUORUM] } }))[0]!.text, /contract CSTRANGE.*nothing here shows/);
});

test("registry: an id bound by the #983 registry is out of every manager's reach; one not bound, or bound to another, is not", async () => {
  const kept = { build: wasmOfBuild("#983"), admin: ISSUER, roles: { manager: [ISSUER] } };
  assert.deepEqual(await verdicts({ ...kept, bound: QUORUM }), ["ok"]);
  const free = await lines({ ...kept, bound: new SimulationError("get_auditor: HostError") });
  assert.deepEqual(free.map((l) => l.verdict), ["warn"]);
  assert.match(free[0]!.text, /bind auditor id 21, which is not bound yet/);
  assert.deepEqual(await verdicts({ ...kept, bound: OTHER }), ["fail"]);
  await assert.rejects(lines({ ...kept, bound: new Error("fetch failed") }), /fetch failed/, "no answer is not an unbound id");
});

test("registry: code whose roles are not known here, or a read that fails, is a fact not checked", async () => {
  assert.deepEqual(await verdicts({ build: "ee".repeat(32), admin: null, roles: { manager: [QUORUM] } }), ["unchecked"]);
  const down = await registryLines({ contract: QUORUM }, BUILDS, async () => Promise.reject(new Error("fetch failed")));
  assert.deepEqual(down.map((l) => l.verdict), ["unchecked"]);
  await assert.rejects(readRegistryAccess(REGISTRY, 21, { ...port({}), call: async (_c, fn) => (fn === "get_role_member_count" ? undefined : null) }), /no number of holders/);
  assert.equal((await readAccessOf(QUORUM, port({ roles: { manager: [QUORUM] } }))).auditorId, 21, "the registry is the one of the contract's own configuration");
  await assert.rejects(readAccessOf(OTHER, port({})), /could not be read/);
  for (const half of [{ wasm: WARRANT, registry: REGISTRY, auditorId: null }, { wasm: WARRANT, registry: null, auditorId: 3 }]) await assert.rejects(readAccessOf(OTHER, port({ contracts: { [OTHER]: half } })), /could not be read/);
  await assert.rejects(readRegistryAccess(REGISTRY, 21, { ...port({}), call: async (_c, fn) => (fn === "get_role_member_count" ? -1 : null) }), /no number of holders/);
});

test("registry: the builds whose roles are known are the ones this repository carries", () => {
  const sums = ["wasm/SHA256SUMS", "wasm/oz-983/SHA256SUMS"].map((f) => readFileSync(join(REPO_ROOT, f), "utf8")).join("\n");
  assert.deepEqual(Object.keys(REGISTRY_BUILDS).sort(), [...sums.matchAll(/^([0-9a-f]{64})\s+\S*auditor-registry\S*$/gm)].map((m) => m[1]!).sort());
});

test("verify: the registry's admin is read for a live instance, and a snapshot says that it does not hold it", async () => {
  const sc = await scenario();
  const run = async (registry: (c: string) => Promise<RegistryAccess>, argv: string[] = ["--setup"]) => {
    const out: string[] = [];
    const d = { out: (l: string) => out.push(l), root: REPO_ROOT, env: {}, reader: () => ({ reader: sc.reader, info: sc.info }), sleep: async () => undefined, registry } as VerifyDeps;
    return { code: await runVerify(parseVerifyArgs(["--contract", sc.info.contract, ...argv]), d), text: out.join("\n") };
  };
  const good = await run(quorumOnly);
  assert.equal(good.code, 0, good.text);
  assert.match(good.text, /ok +nobody but the quorum's contract can replace/);
  const kept = await run(async (c) => ({ ...(await quorumOnly(c)), admin: ISSUER }));
  assert.equal(kept.code, 0, kept.text);
  assert.match(kept.text, /WARN the account GISSUER can still replace/);
  assert.match(kept.text, /1 warnings/);
  assert.equal((await run(async () => Promise.reject(new Error("fetch failed")))).code, INCOMPLETE);
  assert.doesNotMatch((await run(quorumOnly, ["--warrant", "1"])).text, /can replace the registry's key of/, "one warrant alone does not print the setup");
  const out: string[] = [];
  const offline = { out: (l: string) => out.push(l), root: REPO_ROOT, env: {}, reader: () => assert.fail("no network"), registry: () => assert.fail("no network"), sleep: async () => undefined } as unknown as VerifyDeps;
  await runVerify(parseVerifyArgs(["--snapshot", join(REPO_ROOT, "fixtures/demo/snapshot.json")]), offline);
  assert.match(out.join("\n"), /is not in a snapshot/);
});

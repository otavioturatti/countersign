/**
 * npm run inspect (src/inspect.ts, src/inspect-cli.ts): who can replace the
 * auditor key of any confidential token. The real tokens replay the RPC's
 * recorded answers (inspect-rpc.ts); the cases no deployed token shows use a
 * fake registry. No network.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { xdr } from "@stellar/stellar-sdk";
import { ContractError, SimulationError, type Executable } from "@warrant/chain";

import { NETWORKS, parseInspectArgs, repoPins, runInspect } from "../src/inspect-cli.js";
import { exitCode, inspectToken, inspectionLines, type Inspection, type InspectPort, type Signers } from "../src/inspect.js";
import { REPO_ROOT } from "../src/infra.js";
import { REGISTRY_BUILDS, type HolderContract } from "../src/registry-access.js";
import { CASES, recorded, replayServer, type CaseName } from "./inspect-rpc.js";

const calls = recorded().cases;
const instance = (name: string) => JSON.parse(readFileSync(join(REPO_ROOT, `reference/${name}.json`), "utf8")) as { contract: string; registry: string; token: string; auditorId: number };

async function run(name: CaseName): Promise<{ code: number; text: string; json: Inspection }> {
  const c = CASES[name];
  const args = { ...c, rpc: "", json: false };
  const out: string[] = [];
  const code = await runInspect(args, replayServer(calls[name]), (l) => out.push(l));
  const js: string[] = [];
  assert.equal(await runInspect({ ...args, json: true }, replayServer(calls[name]), (l) => js.push(l)), code, "--json exits alike");
  return { code, text: out.join("\n"), json: JSON.parse(js.join("\n")) as Inspection };
}

test("inspect: the reference token: a verdict for each key it counts, and none for the contract that runs the gate skeleton", async () => {
  const ref = instance("testnet");
  assert.equal(CASES.reference.token, ref.token);
  const { code, text, json } = await run("reference");
  assert.equal(code, 3, text);
  assert.equal(json.verdict.kind, "unknown");
  assert.match(text, /verdict: of the 13 auditor keys found in this token's registry \(ids 0 to 199\), nobody can replace 11; only contract CDIHT3EW\w+ \(a superseded build\) can replace id 5, once, when its guardians complete a key; could not tell for id 2: contract CDQSZRJL\w+ may write it, and what its code allows is not judged here$/);
  const skeleton = json.holders.find((h) => h.address.startsWith("CDQSZRJL"))!;
  assert.deepEqual([skeleton.build, skeleton.notInstance], [undefined, "warrant-skeleton"]);
  assert.equal(json.registry, ref.registry);
  assert.equal(json.admin, null);
  const own = json.keys.find((k) => k.id === ref.auditorId)!;
  assert.deepEqual([own.writers, own.spent], [[], [ref.contract]], "only the instance's contract has the right, and it wrote its one key");
  assert.equal(json.holders.find((h) => h.address === ref.contract)!.build, "warrant-dec20");
  assert.ok(json.holders.every((h) => h.kind === "contract"));
});

test("inspect: the second instance: one key, written by a contract that writes only once", async () => {
  const i = instance("three-people");
  assert.equal(CASES.threePeople.token, i.token);
  const { code, text, json } = await run("threePeople");
  assert.equal(code, 0, text);
  assert.match(text, new RegExp(`verdict: nobody can replace the key that reads this token's transfers: no account may write it, and contract ${i.contract}, which may, writes a key only once and already has \\(the only key found at ids 0 to 199\\)$`));
  assert.match(text, /Countersign build warrant-dec27/);
  assert.equal(json.keys[0]!.key.length, 128);
});

test("inspect: a token whose operator is still the registry's admin: one account can replace the key", async () => {
  assert.equal(CASES.operatorAdmin.token, instance("checked").token);
  const { code, text, json } = await run("operatorAdmin");
  assert.equal(code, 0, text);
  assert.match(text, /verdict: one account can replace the key that reads this token's transfers: G[A-Z2-7]{55} \(the only key found at ids 0 to 199\)$/);
  assert.match(text, /admin and manager: G\w+ \(account; one signer\)/);
  assert.equal(json.verdict.kind, "accounts");
});

test("inspect: an id the #983 registry bound is out of the admin's reach", async () => {
  const { code, text, json } = await run("bound");
  assert.equal(code, 0, text);
  assert.ok(json.admin?.startsWith("G"), "the registry still has an admin");
  assert.equal(json.verdict.kind, "nobody");
  assert.match(text, /nobody can replace the key .*contract CCFOOMWA\w+, which may, writes a key only once and already has/);
});

test("inspect: a mainnet token whose registry answers to a multisig says how many signers it needs", async () => {
  const { code, text } = await run("mainnet");
  assert.equal(code, 0, text);
  assert.match(text, /on mainnet, ledger \d+/);
  assert.match(text, /verdict: one account can replace .*: G\w+ \(needs 2 of its 3 signers\) \(the only key/);
});

test("inspect: a contract that is not a confidential token, and an address with nothing there: exit 1", async () => {
  const other = await run("notAToken");
  assert.equal(other.code, 1);
  assert.match(other.text, /verdict: this contract is not an OpenZeppelin confidential token$/);
  const none = await run("nothingThere");
  assert.equal(none.code, 1);
  assert.match(none.text, /verdict: there is no contract at this address on this network$/);
});

test("inspect: an RPC of another network is refused before anything else is read", async () => {
  const c = CASES.reference;
  await assert.rejects(runInspect({ ...c, network: "mainnet", rpc: "", json: false }, replayServer({ network: { passphrase: NETWORKS.testnet.passphrase } }), () => assert.fail("nothing to print")), /serves "Test SDF.*not the mainnet/);
});

const buildOf = (name: string) => Object.keys(REGISTRY_BUILDS).find((k) => REGISTRY_BUILDS[k] === name)!;
const PINS = { tokenWasm: ["70".repeat(32)], builds: [{ sha256: "ab".repeat(32), name: "ours" }, { sha256: "aa".repeat(32), name: "old", supersededBy: "ours" }, { sha256: "0a".repeat(32), name: "skeleton", role: "gate" as const }, { sha256: "0b".repeat(32), name: "bench", role: "bench" as const }] };
const [REGISTRY, OURS, STRANGE, OLD, GATE, BENCH] = ["CREGISTRY", "COURS", "CSTRANGE", "COLD", "CGATE", "CBENCH"];
const CODE: Record<string, string> = { COURS: "ab", COLD: "aa", CGATE: "0a", CBENCH: "0b" };
interface World {
  executable?: Executable;
  auditor?: string | null;
  registry?: string;
  admin?: string | null;
  roles?: Record<string, string[]>;
  over?: string | null;
  bound?: Record<number, string>;
  keys?: number[];
  signers?: Signers | null;
  /** What our contracts say of their key: written, confirmed and not written, or none (KeyNotSet). */
  written?: boolean | null | Error;
}
function port(w: World): InspectPort {
  const text = (v: xdr.ScVal) => v.sym().toString();
  return {
    ledger: async () => 7,
    token: async () => ({ executable: w.executable ?? { kind: "wasm", sha256: PINS.tokenWasm[0]! }, auditor: w.auditor === undefined ? REGISTRY : w.auditor, verifier: "CVERIFIER" }),
    keys: async (_r, ids) => (w.keys ?? [0]).filter((id) => ids.includes(id)).map((id) => ({ id, key: "11".repeat(64) })),
    account: async () => (w.signers === undefined ? { weights: [1], needs: 0 } : w.signers),
    contract: async (id) => (id === REGISTRY ? { wasm: w.registry ?? buildOf("v0.8.0"), registry: null, auditorId: null } : CODE[id] ? { wasm: CODE[id].repeat(32), registry: REGISTRY, auditorId: 0 } : { wasm: "cd".repeat(32), registry: null, auditorId: null }),
    call: async (c, fn, a) => {
      if (fn === "group_key") {
        assert.ok(c === OURS || c === OLD, "only an instance build is asked for its key");
        if (w.written === null) throw new ContractError(5, fn);
        if (w.written instanceof Error) throw w.written;
        return { in_registry: w.written ?? true };
      }
      if (fn === "get_admin") return w.admin ?? null;
      if (fn === "get_role_admin") return w.over ?? null;
      if (fn === "get_role_member_count") return (w.roles?.[text(a[0]!)] ?? []).length;
      if (fn === "get_role_member") return w.roles![text(a[0]!)]![a[1]!.u32()];
      if (fn === "get_auditor") {
        const b = w.bound?.[a[0]!.u32()];
        if (!b) throw new ContractError(3301, fn);
        return b;
      }
      throw new Error(`unexpected ${fn}`);
    },
  };
}
const ask = (w: World) => inspectToken("CTOKEN", port(w), PINS);

test("inspect: what no deployed token shows", async (t) => {
  const cases: [string, World, Inspection["verdict"]["kind"], RegExp][] = [
    ["several accounts are counted and named", { admin: "GONE", roles: { manager: ["GTWO", OURS] } }, "accounts", /^any of 2 accounts can replace the key .*: GONE or GTWO \(the only key/],
    ["several keys, all in one account's reach", { admin: "GONE", keys: [0, 4] }, "accounts", /^one account can replace any of the 2 auditor keys found in this token's registry \(ids 0 to 199\): GONE$/],
    ["the #983 registry: only the id that is not bound is in the manager's reach", { registry: buildOf("#983"), admin: "GONE", keys: [0, 4], bound: { 0: OURS } }, "accounts", /^of the 2 auditor keys found .*, one account can replace id 4: GONE; nobody can replace id 0$/],
    ["a contract of unknown code may hide an account", { admin: null, roles: { manager: [STRANGE] } }, "unknown", /^could not tell .*contract CSTRANGE may write it, and what its code allows is not judged here/],
    ["the gate skeleton is not an instance build, and nothing is said of who controls it", { roles: { manager: [GATE] } }, "unknown", /^could not tell .*contract CGATE may write it/],
    ["nor is the cost bench", { roles: { manager: [BENCH, OURS] } }, "unknown", /^could not tell .*contract CBENCH may write it/],
    ["our contract before its key is made", { roles: { manager: [OURS] }, written: null }, "contracts", /^only contract COURS can replace the key .*, once, when its guardians complete a key/],
    ["a superseded build before its key is made is named as one", { roles: { manager: [OLD] }, written: null }, "contracts", /^only contract COLD \(a superseded build\) can/],
    ["a key its guardians confirmed and nobody wrote: anyone can have it written", { roles: { manager: [OURS] }, written: false }, "anyone", /^anyone can make contract COURS replace the key .* with the key its guardians confirmed/],
    ["our contract whose state cannot be read", { roles: { manager: [OURS] }, written: new SimulationError("archived") }, "unknown", /^could not tell .*contract COURS may write it/],
    ["a role that appoints managers is not followed", { over: "boss", roles: { manager: [OURS], boss: [] } }, "unknown", /^could not tell .*the role boss may appoint managers/],
    ["no admin and no manager", {}, "nobody", /^nobody can replace the key/],
    ["our contract writes its own id and no other", { roles: { manager: [OURS] }, keys: [4] }, "nobody", /^nobody can replace/],
    ["a registry without a key", { admin: "GONE", keys: [] }, "unknown", /no auditor key was found in its registry at ids 0 to 199$/],
    ["a registry of unknown code", { registry: "ee".repeat(32), admin: "GONE" }, "unknown", /its registry CREGISTRY runs code that is not known here$/],
    ["a token of unknown code is never called safe", { executable: { kind: "wasm", sha256: "99".repeat(32) }, roles: { manager: [OURS] } }, "unknown", /the token's own code is not known here$/],
    ["code its owner can repoint", { executable: { kind: "external-ref" }, auditor: null }, "unknown", /^could not tell/],
    ["a Stellar asset", { executable: { kind: "stellar-asset" }, auditor: null }, "not-a-token", /is not an OpenZeppelin confidential token$/],
  ];
  for (const [name, w, kind, text] of cases) {
    await t.test(name, async () => {
      const r = await ask(w);
      assert.equal(r.verdict.kind, kind, r.verdict.text);
      assert.match(r.verdict.text, text);
      assert.equal(exitCode(r), kind === "unknown" ? 3 : kind === "not-a-token" ? 1 : 0);
      assert.equal(inspectionLines(r, "testnet").at(-1), `verdict: ${r.verdict.text}`);
    });
  }
  await t.test("an account whose signers cannot reach its threshold holds the right and cannot use it now", async () => {
    const r = await ask({ admin: "GONE", signers: { weights: [0], needs: 1 } });
    assert.equal(r.verdict.text, "the only account with the right to replace the key that reads this token's transfers cannot sign now, because its signers cannot reach the weight it asks for: GONE (the only key found at ids 0 to 199)");
    assert.equal(exitCode(r), 3);
    assert.ok(inspectionLines(r, "testnet").includes("    can be replaced by: GONE (cannot sign now)"));
  });
  await t.test("an account that is not on the ledger is said not to be there", async () => {
    const r = await ask({ admin: "GONE", signers: null });
    assert.equal(r.verdict.text, "the only account with the right to replace the key that reads this token's transfers is not on the ledger, and cannot sign until someone creates it: GONE (the only key found at ids 0 to 199)");
    assert.equal(exitCode(r), 3);
  });
  await t.test("next to an account that cannot sign, whoever else can write the key is still named", async () => {
    const mixed = await inspectToken("CTOKEN", { ...port({ admin: "GONE", roles: { manager: ["GTWO"] } }), account: async (id) => (id === "GONE" ? null : { weights: [1], needs: 1 }) }, PINS);
    assert.match(mixed.verdict.text, /^one account can replace the key .*: GTWO \(the only key/);
    assert.equal(exitCode(mixed), 0);
    const pending = await ask({ admin: "GONE", signers: null, roles: { manager: [OURS] }, written: null });
    assert.match(pending.verdict.text, /^could not tell .*: account GONE has the right and is not on the ledger, and cannot sign until someone creates it; contract COURS can write it once, when its guardians complete a key/);
    assert.equal(exitCode(pending), 3);
  });
  await t.test("how an account signs", async () => {
    const line = async (signers: Signers | null) => inspectionLines(await ask({ admin: "GONE", signers }), "testnet").find((l) => l.startsWith("  admin: "))!;
    assert.match(await line({ weights: [1, 1], needs: 1 }), /2 signers, and one of them is enough/);
    assert.match(await line({ weights: [0, 2, 3], needs: 4 }), /2 signers, needs a weight of 4 of 5/);
    assert.match(await line({ weights: [0], needs: 0 }), /cannot sign now/);
    assert.match(await line(null), /not on the ledger now/);
  });
  await t.test("a read that fails is an error, not an answer", async () => {
    await assert.rejects(inspectToken("CTOKEN", { ...port({}), call: async () => Promise.reject(new Error("fetch failed")) }, PINS), /fetch failed/);
  });
});

test("inspect: the arguments", () => {
  const token = CASES.reference.token;
  assert.deepEqual(parseInspectArgs(["--token", token]), { token, network: "testnet", rpc: NETWORKS.testnet.rpc, json: false });
  assert.deepEqual(parseInspectArgs([`--token=${token}`, "--network=mainnet", "--json"]), { token, network: "mainnet", rpc: NETWORKS.mainnet.rpc, json: true });
  assert.equal(parseInspectArgs(["--help"]), "help");
  const refused: [string[], RegExp][] = [
    [[], /say which token/],
    [["--token", "CABC"], /not a contract address/],
    [["--token", `${token.slice(0, -1)}A`], /not a contract address/],
    [["--token", "GCUF53MTL6YIMSN26F3PFFEDP3GQW37T67OQUBTBWMJFWM2H2GRYF7ED"], /is an account/],
    [["--token", token, "--network", "futurenet"], /testnet or mainnet/],
    [["--token", token, "--rpc", "file:///x"], /https address of an RPC/],
    [["--token", token, "--send"], /unknown option/],
  ];
  for (const [argv, why] of refused) assert.throws(() => parseInspectArgs(argv), why);
});

test("inspect: it knows the token and the builds this repository pins", () => {
  const pins = repoPins();
  assert.equal(pins.tokenWasm.length, 1);
  for (const name of ["warrant-dec20", "warrant-dec27"]) assert.ok(pins.builds.some((b) => b.name === name), name);
});

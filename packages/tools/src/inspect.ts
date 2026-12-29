/**
 * Who can replace the auditor key that reads the transfers of a confidential
 * token, for any token: the reads and the verdict of npm run inspect. No
 * network code here (InspectPort) and nothing of Node, so that the page can
 * ask the same questions.
 *
 * A token of OpenZeppelin (v0.8.0) names its auditor registry once, in its
 * constructor. Each of its accounts picks an auditor id when it registers,
 * and the amounts of its transfers are readable with the key the registry
 * holds for that id. The token keeps no list of the ids its accounts picked,
 * so every key found in the registry counts here.
 *
 * "Could not tell" is an answer: code this repository does not know could
 * hold a way in that these reads do not show.
 */

import { notPlainWasm, wasmOf, type Executable } from "@warrant/chain";

import { REGISTRY_BUILDS, readBound, readRegistryAccess, type HolderContract, type RegistryPort } from "./registry-access.js";

/** Auditor ids looked at in every registry, from 0; the ids its contracts are configured with are added. */
export const IDS = 200;

export interface TokenRead {
  executable: Executable;
  /** The addresses the token's storage names, when it names them. */
  auditor: string | null;
  verifier: string | null;
}

/** Who signs for a classic account; null when the account is not on the ledger. */
export interface Signers {
  weights: number[];
  /** The medium threshold: what an account needs to authorize a contract call. */
  needs: number;
}

export interface InspectPort extends RegistryPort {
  ledger(): Promise<number>;
  token(id: string): Promise<TokenRead>;
  /** The keys the registry holds for these ids, as hex. */
  keys(registry: string, ids: number[]): Promise<{ id: number; key: string }[]>;
  /** Absent: the answer says nothing of signers. */
  account?(id: string): Promise<Signers | null>;
}

export interface Build {
  sha256: string;
  name?: string;
  supersededBy?: string;
}

export interface InspectPins {
  /** The confidential token's code (wasm/SHA256SUMS). */
  tokenWasm: readonly string[];
  /** This repository's builds (deployments/warrant-wasm.json). */
  builds: readonly Build[];
}

export interface KeyFound {
  id: number;
  key: string;
  /** The address the id is bound to, for good (#983 registry only). */
  bound: string | null;
  /** Every address that can replace it. */
  writers: string[];
}

export interface Holder {
  address: string;
  kind: "account" | "contract";
  roles: string[];
  /** Accounts, when they were read; null: not on the ledger. */
  signers?: Signers | null;
  /** Contracts: the code, and the build of this repository it is, if any. */
  wasm?: string | null;
  build?: string;
  supersededBy?: string;
  /** The one auditor id a build of this repository writes. */
  auditorId?: number;
}

export type VerdictKind = "accounts" | "contracts" | "nobody" | "unknown" | "not-a-token";

export interface Inspection {
  token: string;
  ledger: number;
  /** Whether it is OpenZeppelin's confidential token, and how that was decided. */
  recognised: "yes" | "no" | "unknown";
  how: string;
  registry: string | null;
  registryBuild: string | null;
  admin: string | null;
  roleAdmin: string | null;
  holders: Holder[];
  keys: KeyFound[];
  /** The first auditor ids looked at: 0 to idsRead - 1. */
  idsRead: number;
  verdict: { kind: VerdictKind; text: string };
}

const list = (xs: string[], or = "and"): string => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ${or} ${xs.at(-1)}`);
const plural = (n: number, one: string): string => (n === 1 ? one : `${one}s`);

function recognise(t: TokenRead, pins: InspectPins): Pick<Inspection, "recognised" | "how"> {
  const x = t.executable;
  const wasm = wasmOf(x);
  if (wasm !== null && pins.tokenWasm.includes(wasm)) return { recognised: "yes", how: `its code is byte for byte the OpenZeppelin v0.8.0 token of wasm/SHA256SUMS (sha256 ${wasm})` };
  if (wasm !== null && t.auditor !== null && t.verifier !== null) {
    return { recognised: "unknown", how: `it names an auditor registry and a proof verifier, as that token does, but its code (sha256 ${wasm}) is not one this repository knows` };
  }
  if (wasm !== null) return { recognised: "no", how: `its code (sha256 ${wasm}) is not that token's, and it names no auditor registry and proof verifier` };
  if (x.kind === "not-live") return { recognised: "no", how: "no contract was found at this address on this network: never deployed here, or archived" };
  if (x.kind === "stellar-asset") return { recognised: "no", how: `it is ${notPlainWasm(x)}` };
  return { recognised: "unknown", how: `its code is ${notPlainWasm(x)}` };
}

export async function inspectToken(token: string, port: InspectPort, pins: InspectPins): Promise<Inspection> {
  const ledger = await port.ledger();
  const t = await port.token(token);
  const r: Inspection = { token, ledger, ...recognise(t, pins), registry: t.auditor, registryBuild: null, admin: null, roleAdmin: null, holders: [], keys: [], idsRead: 0, verdict: { kind: "unknown", text: "" } };
  const say = (kind: VerdictKind, text: string): Inspection => ({ ...r, verdict: { kind, text } });
  const unsure = (why: string) => say("unknown", `could not tell who can replace the key that reads the transfers of this token: ${why}`);
  if (r.recognised === "no") {
    r.registry = null;
    return say("not-a-token", t.executable.kind === "not-live" ? "there is no contract at this address on this network" : "this contract is not an OpenZeppelin confidential token");
  }
  if (t.auditor === null) return unsure(r.recognised === "yes" ? "its registry could not be read" : "its code is not known here");

  const registry = t.auditor;
  const { wasm } = await port.contract(registry);
  r.registryBuild = (wasm !== null && REGISTRY_BUILDS[wasm]) || null;
  if (r.registryBuild === null) return unsure(`its registry ${registry} runs code that is not known here`);

  const access = await readRegistryAccess(registry, 0, port);
  r.admin = access.admin;
  r.roleAdmin = access.roleAdmin ?? null;
  const contracts: Record<string, HolderContract> = { ...access.contracts };
  const configured = Object.values(contracts).flatMap((c) => (c.registry === registry && c.auditorId !== null ? [c.auditorId] : []));
  r.idsRead = IDS;
  const ids = [...new Set([...Array.from({ length: IDS }, (_, i) => i), ...configured])];
  const found = (await port.keys(registry, ids)).sort((a, b) => a.id - b.id);

  const build = (c: HolderContract | undefined): Build | undefined => (c && c.wasm !== null && c.registry !== null && c.auditorId !== null ? pins.builds.find((b) => b.sha256 === c.wasm) : undefined);
  const powers = new Map<string, string[]>();
  const add = (who: string, what: string) => powers.set(who, [...(powers.get(who) ?? []), what]);
  if (access.admin !== null) add(access.admin, "admin");
  for (const m of access.managers) add(m, "manager");
  for (const g of access.granters) add(g, `holder of the role ${access.roleAdmin}, which grants manager`);

  const roleHolders = [...powers.keys()];
  /** Our builds write one id of one registry; of other code nothing is known, so it counts for every id. */
  const writes = (who: string, id: number): boolean => {
    const c = contracts[who];
    return !build(c) || (c!.registry === registry && c!.auditorId === id);
  };
  for (const k of found) {
    const bound = r.registryBuild === "#983" ? (k.id === 0 ? access.bound : await readBound(registry, k.id, port)) : null;
    if (bound !== null) {
      add(bound, `the only address that writes auditor id ${k.id}, bound to it for good`);
      if (bound.startsWith("C")) contracts[bound] ??= await port.contract(bound);
    }
    r.keys.push({ ...k, bound, writers: bound !== null ? [bound] : roleHolders.filter((who) => writes(who, k.id)) });
  }
  for (const [address, roles] of powers) {
    if (address.startsWith("G")) r.holders.push({ address, kind: "account", roles, ...(port.account ? { signers: await port.account(address) } : {}) });
    else {
      const c = contracts[address];
      const b = build(c);
      r.holders.push({ address, kind: "contract", roles, wasm: c?.wasm ?? null, ...(b ? { build: b.name ?? b.sha256, auditorId: c!.auditorId!, ...(b.supersededBy ? { supersededBy: b.supersededBy } : {}) } : {}) });
    }
  }

  if (r.recognised !== "yes") return unsure("the token's own code is not known here");
  if (r.keys.length === 0) return unsure(`no auditor key was found in its registry at ids 0 to ${IDS - 1}`);
  const isAccount = (who: string) => who.startsWith("G");
  const accounts = [...new Set(r.keys.flatMap((k) => k.writers.filter(isAccount)))];
  const others = [...new Set(r.keys.flatMap((k) => k.writers.filter((w) => !isAccount(w))))];
  const n = r.keys.length;
  const one = "the key that reads every transfer of this token";
  if (accounts.length > 0) {
    const hit = r.keys.filter((k) => k.writers.some(isAccount)).length;
    const what = n === 1 ? one : hit === n ? `any of the ${n} auditor keys in the registry of this token` : `${hit} of the ${n} auditor keys in the registry of this token`;
    return say("accounts", `${accounts.length === 1 ? "one account" : `any of ${accounts.length} accounts`} can replace ${what}: ${list(accounts.map((a) => a + quorumText(r.holders.find((h) => h.address === a)?.signers)), "or")}`);
  }
  const strange = others.filter((w) => !build(contracts[w]));
  if (strange.length > 0) return unsure(`no account holds the power directly, but ${plural(strange.length, "contract")} ${list(strange)} can, and what ${strange.length === 1 ? "its" : "their"} code allows is not known here`);
  if (r.roleAdmin !== null && r.keys.some((k) => k.bound === null)) return unsure(`the registry lets the role ${r.roleAdmin} appoint managers, and who can come to hold that role was not followed`);
  const target = n === 1 ? one : `any of the ${n} auditor keys in the registry of this token`;
  if (others.length === 0) return say("nobody", `nobody can replace ${target}: no admin, no manager and no contract can write ${n === 1 ? "it" : "them"}`);
  return say("contracts", `no account can replace ${target}; ${others.length === 1 ? `only contract ${others[0]} can` : n === 1 ? `only contracts ${list(others)} can` : "only contracts can, each the key of its own auditor id"}`);
}

/** For an account that no single key signs for: what it needs, so that the verdict does not pass it off as one person. */
const quorumText = (s: Signers | null | undefined): string => (s && !s.weights.some((w) => w >= Math.max(1, s.needs)) ? ` (${signersText(s).slice(2)})` : "");

/** How an account signs, in words that follow its address. */
function signersText(s: Signers | null | undefined): string {
  if (s === undefined) return "";
  if (s === null) return "; not on the ledger now";
  const live = s.weights.filter((w) => w > 0);
  const total = live.reduce((a, b) => a + b, 0);
  const needs = Math.max(1, s.needs);
  if (total < needs) return "; its signers cannot reach the weight it asks for, so it cannot sign now";
  if (live.some((w) => w >= needs)) return live.length === 1 ? "; one signer" : `; ${live.length} signers, and one of them is enough`;
  return live.every((w) => w === 1) ? `; needs ${needs} of its ${live.length} signers` : `; ${live.length} signers, needs a weight of ${needs} of ${total}`;
}

/** The answer as lines for a terminal: the facts, then the verdict last. */
export function inspectionLines(r: Inspection, network: string): string[] {
  const out = [`token ${r.token} on ${network}, ledger ${r.ledger}`, ""];
  out.push(`OpenZeppelin confidential token: ${r.recognised === "unknown" ? "could not tell" : r.recognised}, ${r.how}`);
  if (r.registry !== null) out.push(`auditor registry: ${r.registry}${r.registryBuild === "v0.8.0" ? " (OpenZeppelin v0.8.0)" : r.registryBuild === "#983" ? " (OpenZeppelin's, with our fix for #983)" : " (its code is not known here)"}`);
  if (r.idsRead > 0) {
    out.push("", `auditor keys in the registry (ids 0 to ${r.idsRead - 1} looked at; each account of the token picks its id when it registers):`);
    if (r.keys.length === 0) out.push("  none");
    for (const k of r.keys) out.push(`  id ${k.id}: ${k.key}`, `    can be replaced by: ${k.writers.length ? k.writers.join(", ") : "nobody"}${k.bound !== null ? " (bound to it for good)" : ""}`);
    out.push("", "who holds a power over the registry:");
    if (r.admin === null) out.push("  admin: none");
    for (const h of r.holders) {
      const what = h.kind === "account" ? `account${signersText(h.signers)}` : h.build ? `contract, Countersign build ${h.build}${h.supersededBy ? ` (superseded by ${h.supersededBy})` : ""}, writes only auditor id ${h.auditorId}` : `contract, ${h.wasm ? `code not known here (sha256 ${h.wasm})` : "its code could not be read"}`;
      out.push(`  ${list(h.roles)}: ${h.address} (${what})`);
    }
    if (r.holders.length === 0) out.push("  managers: none");
    if (r.roleAdmin !== null) out.push(`  the role ${r.roleAdmin} appoints managers too`);
    out.push("", "A replaced key reads the transfers made after the change. Earlier ones stay readable with the key they were made under.", "Who knows the secret of a key today is not visible on the network.");
  }
  out.push("", `verdict: ${r.verdict.text}`);
  return out;
}

/** 0: a verdict. 1: not this kind of token, or nothing there. 3: could not tell. (2 is bad usage or a network that did not answer.) */
export const exitCode = (r: Inspection): number => (r.verdict.kind === "not-a-token" ? 1 : r.verdict.kind === "unknown" ? 3 : 0);

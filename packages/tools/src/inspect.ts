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
 * What a contract with the right to write a key can do depends on its code.
 * Every instance build of deployments/warrant-wasm.json, read at the commit
 * of its pin, writes the key of its own auditor id and of no other, once: the
 * key its guardians confirmed (KeyAlreadySet after that), with no admin and no
 * upgrade. So the contract is asked whether it has written it (group_key).
 * The gate skeleton and the cost bench write only their own id too; what else
 * they allow is not judged.
 *
 * "Could not tell" is an answer: code this repository does not know could
 * hold a way in that these reads do not show.
 */

import { ContractError, SimulationError, notPlainWasm, wasmOf, type Executable } from "@warrant/chain";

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
  /** "gate" and "bench" are not builds for an instance; absent: an instance build. */
  role?: "instance" | "gate" | "bench";
  supersededBy?: string;
}

/** The one key an instance build writes: not made yet, confirmed by its guardians and not written (anyone can have it written), or written; "unread" when the contract did not say. */
export type OwnKey = "not-made" | "confirmed" | "written" | "unread";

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
  /** Every address that can, or may be able to, replace it. */
  writers: string[];
  /** Contracts with the right to write it whose code writes a key once, and already did. */
  spent: string[];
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
  /** The gate skeleton or the cost bench: a build of this repository, and not one for an instance. */
  notInstance?: string;
  /** The one auditor id a build of this repository writes. */
  auditorId?: number;
  ownKey?: OwnKey;
}

export type VerdictKind = "accounts" | "anyone" | "contracts" | "nobody" | "unknown" | "not-a-token";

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

  /** A build of this repository, by its code and a configuration that could be read. */
  const pinned = (c: HolderContract | undefined): Build | undefined => (c && c.wasm !== null && c.registry !== null && c.auditorId !== null ? pins.builds.find((b) => b.sha256 === c.wasm) : undefined);
  const isInstance = (b: Build | undefined): boolean => b !== undefined && (b.role ?? "instance") === "instance";
  const powers = new Map<string, string[]>();
  const add = (who: string, what: string) => powers.set(who, [...(powers.get(who) ?? []), what]);
  if (access.admin !== null) add(access.admin, "admin");
  for (const m of access.managers) add(m, "manager");
  for (const g of access.granters) add(g, `holder of the role ${access.roleAdmin}, which grants manager`);
  const roleHolders = [...powers.keys()];
  for (const k of found) {
    const bound = r.registryBuild === "#983" ? (k.id === 0 ? access.bound : await readBound(registry, k.id, port)) : null;
    if (bound !== null) {
      add(bound, `the only address that writes auditor id ${k.id}, bound to it for good`);
      if (bound.startsWith("C")) contracts[bound] ??= await port.contract(bound);
    }
    r.keys.push({ ...k, bound, writers: [], spent: [] });
  }
  const own: Record<string, OwnKey> = Object.fromEntries(
    await Promise.all(Object.entries(contracts).filter(([, c]) => isInstance(pinned(c))).map(async ([id]) => [id, await ownKey(id, port)] as const)),
  );
  /** Our builds write one id of one registry; of other code nothing is known, so it counts for every id. */
  const writes = (who: string, id: number): boolean => {
    const c = contracts[who];
    return !pinned(c) || (c!.registry === registry && c!.auditorId === id);
  };
  for (const k of r.keys) {
    const holders = k.bound !== null ? [k.bound] : roleHolders.filter((who) => writes(who, k.id));
    k.writers = holders.filter((who) => own[who] !== "written");
    k.spent = holders.filter((who) => own[who] === "written");
  }
  for (const [address, roles] of powers) {
    if (address.startsWith("G")) r.holders.push({ address, kind: "account", roles, ...(port.account ? { signers: await port.account(address) } : {}) });
    else {
      const c = contracts[address];
      const b = pinned(c);
      const name = b && (b.name ?? b.sha256);
      r.holders.push({ address, kind: "contract", roles, wasm: c?.wasm ?? null, ...(b ? { auditorId: c!.auditorId!, ...(isInstance(b) ? { build: name!, ownKey: own[address]! } : { notInstance: name! }), ...(b.supersededBy ? { supersededBy: b.supersededBy } : {}) } : {}) });
    }
  }

  if (r.recognised !== "yes") return unsure("the token's own code is not known here");
  if (r.keys.length === 0) return unsure(`no auditor key was found in its registry at ${idsText(r)}`);
  return { ...r, verdict: judge(r) };
}

/** Whether an instance build has written its one key; a network that does not answer is an error, not a state. */
async function ownKey(contract: string, port: InspectPort): Promise<OwnKey> {
  try {
    const k = (await port.call(contract, "group_key", [])) as { in_registry?: unknown } | null;
    return k?.in_registry === true ? "written" : k?.in_registry === false ? "confirmed" : "unread";
  } catch (err) {
    if (err instanceof ContractError && err.code === 5) return "not-made"; // KeyNotSet
    if (err instanceof ContractError || err instanceof SimulationError) return "unread";
    throw err;
  }
}

/** The ids looked at: the ones every registry is asked for, and those its contracts are configured with. */
const idsText = (r: Pick<Inspection, "idsRead" | "holders">): string => {
  const more = [...new Set(r.holders.flatMap((h) => (h.auditorId !== undefined && h.auditorId >= r.idsRead ? [h.auditorId] : [])))].sort((a, b) => a - b);
  return `ids 0 to ${r.idsRead - 1}${more.length ? ` and ${list(more.map(String))}` : ""}`;
};

type Fate = Exclude<VerdictKind, "not-a-token">;

/** One sentence that is true of each key it counts: the keys that share an answer share a clause. */
function judge(r: Inspection): Inspection["verdict"] {
  const holder = (a: string) => r.holders.find((h) => h.address === a);
  const isAccount = (a: string) => holder(a)?.kind === "account";
  /** Accounts with the right that no signature can speak for now. That can change, so they are neither "can" nor "nobody". */
  const mute = (a: string) => isAccount(a) && cannotSign(holder(a)?.signers) !== null;
  const signs = (a: string) => isAccount(a) && !mute(a);
  const strange = (a: string) => !isAccount(a) && (holder(a)?.ownKey ?? "unread") === "unread";
  const openRole = (k: KeyFound) => r.roleAdmin !== null && k.bound === null;
  const fate = (k: KeyFound): Fate =>
    k.writers.some(signs) ? "accounts" : k.writers.some((w) => holder(w)?.ownKey === "confirmed") ? "anyone" : k.writers.some((w) => strange(w) || mute(w)) || openRole(k) ? "unknown" : k.writers.length ? "contracts" : "nobody";
  const named = (addresses: string[], or = "and"): string => `${plural(addresses.length, "contract")} ${list(addresses.map((a) => `${a}${holder(a)?.supersededBy ? " (a superseded build)" : ""}`), or)}`;
  const from = (ks: KeyFound[], pick: (a: string) => boolean) => [...new Set(ks.flatMap((k) => k.writers.filter(pick)))];
  /** `alone`: the sentence is about every key found, so there is room for the reason. */
  const clause = (kind: Fate, ks: KeyFound[], what: string, alone: boolean): string => {
    switch (kind) {
      case "accounts": {
        const who = from(ks, signs);
        return `${who.length === 1 ? "one account" : `any of ${who.length} accounts`} can replace ${what}: ${list(who.map((a) => a + quorumText(holder(a)?.signers)), "or")}`;
      }
      case "anyone":
        return `anyone can make ${named(from(ks, (w) => holder(w)?.ownKey === "confirmed"), "or")} replace ${what} with the key its guardians confirmed`;
      case "nobody": {
        const spent = [...new Set(ks.flatMap((k) => k.spent))];
        const why = spent.length === 0 ? "no admin, no manager and no contract may write it" : spent.length === 1 ? `no account may write it, and contract ${spent[0]}, which may, writes a key only once and already has` : "no account may write one, and each contract that may writes a key only once and already has";
        return `nobody can replace ${what}${alone ? `: ${why}` : ""}`;
      }
      case "contracts": {
        const who = from(ks, () => true);
        return `only ${named(who, "or")} can replace ${what}, once, when its guardians complete a key`;
      }
      case "unknown": {
        const who = from(ks, strange);
        const silent = from(ks, mute);
        const pending = from(ks, (w) => holder(w)?.ownKey === "not-made");
        if (silent.length === 1 && who.length + pending.length === 0 && !ks.some(openRole)) return `the only account with the right to replace ${what} ${cannotSign(holder(silent[0]!)!.signers)}: ${silent[0]}`;
        const why = [
          ...silent.map((a) => `account ${a} has the right and ${cannotSign(holder(a)!.signers)}`),
          silent.length && pending.length ? `${named(pending, "or")} can write it once, when its guardians complete a key` : "",
          who.length ? `${named(who)} may write it, and what ${who.length === 1 ? "its" : "their"} code allows is not judged here` : "",
          ks.some(openRole) ? `the role ${r.roleAdmin} may appoint managers, and who can come to hold it was not followed` : "",
        ].filter(Boolean);
        return `could not tell ${alone ? `who can replace ${what}` : `for ${what}`}: ${why.join("; ")}`;
      }
    }
  };
  const groups = (["accounts", "anyone", "nobody", "contracts", "unknown"] as const).map((kind) => ({ kind, ks: r.keys.filter((k) => fate(k) === kind) })).filter((g) => g.ks.length > 0);
  // The verdict's kind is the least reassuring of its clauses.
  const kind = (["accounts", "anyone", "unknown", "contracts", "nobody"] as const).find((k) => groups.some((g) => g.kind === k))!;
  const n = r.keys.length;
  const ids = idsText(r);
  if (groups.length === 1) {
    return { kind, text: n === 1 ? `${clause(kind, r.keys, "the key that reads this token's transfers", true)} (the only key found at ${ids})` : clause(kind, r.keys, `any of the ${n} auditor keys found in this token's registry (${ids})`, true) };
  }
  const some = (ks: KeyFound[]) => (ks.length > 3 ? String(ks.length) : `${plural(ks.length, "id")} ${list(ks.map((k) => String(k.id)))}`);
  return { kind, text: `of the ${n} auditor keys found in this token's registry (${ids}), ${groups.map((g) => clause(g.kind, g.ks, some(g.ks), false)).join("; ")}` };
}

/** Why an account cannot authorize anything now; null when it can, or when its signers were not read. */
export function cannotSign(s: Signers | null | undefined): string | null {
  if (s === undefined) return null;
  if (s === null) return "is not on the ledger, and cannot sign until someone creates it";
  return s.weights.reduce((a, b) => a + b, 0) < Math.max(1, s.needs) ? "cannot sign now, because its signers cannot reach the weight it asks for" : null;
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
  if (cannotSign(s) !== null) return "; its signers cannot reach the weight it asks for, so it cannot sign now";
  if (live.some((w) => w >= needs)) return live.length === 1 ? "; one signer" : `; ${live.length} signers, and one of them is enough`;
  return live.every((w) => w === 1) ? `; needs ${needs} of its ${live.length} signers` : `; ${live.length} signers, needs a weight of ${needs} of ${total}`;
}

const OWN_KEY: Record<OwnKey, string> = {
  written: "wrote its one key and cannot write another",
  confirmed: "its guardians confirmed a key that anyone can have it write",
  "not-made": "has not made its key yet",
  unread: "whether it wrote its key could not be read",
};

function contractText(h: Holder): string {
  if (h.build) return `contract, Countersign build ${h.build}${h.supersededBy ? `, superseded by ${h.supersededBy}` : ""}; writes only auditor id ${h.auditorId}; ${OWN_KEY[h.ownKey ?? "unread"]}`;
  if (h.notInstance) return `contract, ${h.notInstance}: a trial build of this repository and not one for an instance; writes only auditor id ${h.auditorId}; what makes it write is not judged here`;
  return `contract, ${h.wasm ? `code not known here (sha256 ${h.wasm})` : "its code could not be read"}`;
}

/** The answer as lines for a terminal: the facts, then the verdict last. */
export function inspectionLines(r: Inspection, network: string): string[] {
  const out = [`token ${r.token} on ${network}, ledger ${r.ledger}`, ""];
  out.push(`OpenZeppelin confidential token: ${r.recognised === "unknown" ? "could not tell" : r.recognised}, ${r.how}`);
  if (r.registry !== null) out.push(`auditor registry: ${r.registry}${r.registryBuild === "v0.8.0" ? " (OpenZeppelin v0.8.0)" : r.registryBuild === "#983" ? " (OpenZeppelin's, with our fix for #983)" : " (its code is not known here)"}`);
  if (r.idsRead > 0) {
    out.push("", `auditor keys in the registry (${idsText(r)} looked at; each account of the token picks its id when it registers):`);
    if (r.keys.length === 0) out.push("  none");
    const writer = (a: string) => `${a}${cannotSign(r.holders.find((h) => h.address === a)?.signers) !== null ? " (cannot sign now)" : ""}`;
    for (const k of r.keys) out.push(`  id ${k.id}: ${k.key}`, `    can be replaced by: ${k.writers.length ? k.writers.map(writer).join(", ") : "nobody"}${k.bound !== null ? " (the id is bound to one address for good)" : ""}`, ...(k.spent.length ? [`    already written once by: ${k.spent.join(", ")}`] : []));
    out.push("", "who holds a power over the registry:");
    if (r.admin === null) out.push("  admin: none");
    for (const h of r.holders) {
      const what = h.kind === "account" ? `account${signersText(h.signers)}` : contractText(h);
      out.push(`  ${list(h.roles)}: ${h.address} (${what})`);
    }
    if (r.holders.length === 0) out.push("  managers: none");
    if (r.roleAdmin !== null) out.push(`  the role ${r.roleAdmin} appoints managers too`);
    out.push("", "A replaced key reads the transfers made after the change. Earlier ones stay readable with the key they were made under.", "Who knows the secret of a key today is not visible on the network.");
  }
  out.push("", `verdict: ${r.verdict.text}`);
  return out;
}

/** 0: a verdict for every key found. 1: not this kind of token, or nothing there. 3: could not tell, for one key at least, or the one account with the right cannot sign now. (2 is bad usage or a network that did not answer.) */
export const exitCode = (r: Inspection): number => (r.verdict.kind === "not-a-token" ? 1 : r.verdict.kind === "unknown" ? 3 : 0);

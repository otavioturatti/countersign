/**
 * npm run holder: an account holder asks whether a warrant named a transfer of theirs.
 *
 *   npm run holder -- <G... account>                    the demo instance (.warrant-demo/instance.json) if there is
 *                                                       one, else reference/testnet.json
 *   npm run holder -- <G... account> --reference        the reference instance with the three real guardians
 *   npm run holder -- <G... account> --instance <file>  the instance a file names
 *   npm run holder -- <G... account> --contract C... [--token C...]
 *   npm run holder -- <G... account> --snapshot <file>  a recorded snapshot, no network (fixtures/demo/snapshot.json)
 *   ... --recorded                                      no network: the instance as site/data/archive.js recorded it
 *   ... --json                                          the answer as JSON
 *
 * For each warrant whose REVEALED scope names a transfer in which the account
 * is the sender or the receiver: the warrant, its state, the authority, when
 * it was opened, its notice date, when the scope was revealed, which
 * guardians approved and delivered, LATE and the violations. A scope that is
 * still sealed, or that was never revealed, is listed apart: the lookup
 * cannot tell whom it names and says so. It reads what npm run verify reads
 * (the same reader and snapshot), signs nothing, and answers about public
 * data only: anyone can ask about any account.
 *
 * When the testnet cannot be read, the answer comes from the record in
 * site/data/archive.js and says which ledger it stops at. Exit code 0 when
 * the question was answered, 1 when there was nothing to answer from, 2 on
 * bad usage or an unreadable instance file, 3 when a revealed scope names a
 * transfer that could not be read, or the parts the contract refused on a
 * warrant that names the account could not all be looked for (a SKIP line says
 * why): the answer is incomplete. A snapshot from before refused parts were
 * read says "not recorded" and exits 0: nothing was tried and failed.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { StrKey } from "@stellar/stellar-sdk";
import { errorMessage } from "@warrant/chain";

import { archiveFromScript, type InstanceRecord } from "../../../site/src/archive.js";
import { holderLines, holderLookup, type HolderAnswer } from "./holder.js";
import { parseSnapshot, type Snapshot } from "./snapshot.js";
import { partIds, requestChecks, requestTitle, requestsOf } from "./request-checks.js";
import { bold, checkLine, dim, yellow } from "./ui.js";
import { INCOMPLETE, liveDeps, liveSnapshot, resolveInstance, type VerifyDeps } from "./verify.js";

export interface HolderArgs {
  account: string;
  reference: boolean;
  /** Answer from site/data/archive.js without trying the network. */
  recorded: boolean;
  json: boolean;
  instance?: string;
  snapshot?: string;
  contract?: string;
  token?: string;
}

export type HolderDeps = VerifyDeps;

/** The archive the page reads, relative to the repository root. */
export const RECORD_PATH = "site/data/archive.js";

export function parseHolderArgs(argv: string[]): HolderArgs {
  const a: Omit<HolderArgs, "account"> = { reference: false, recorded: false, json: false };
  const accounts: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i]!;
    const value = (name: string) => {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`${name} needs a value`);
      return v;
    };
    switch (k) {
      case "--reference":
        a.reference = true;
        break;
      case "--recorded":
        a.recorded = true;
        break;
      case "--json":
        a.json = true;
        break;
      case "--instance":
        a.instance = value("--instance");
        break;
      case "--snapshot":
        a.snapshot = value("--snapshot");
        break;
      case "--contract":
        a.contract = value("--contract");
        break;
      case "--token":
        a.token = value("--token");
        break;
      default:
        if (k.startsWith("--")) throw new Error(`unknown option ${k} (npm run holder -- --help)`);
        accounts.push(k.toUpperCase());
    }
  }
  if (accounts.length === 0) throw new Error("npm run holder needs an account: npm run holder -- G... [--reference]");
  if (accounts.length > 1) throw new Error("give one account at a time");
  const account = accounts[0]!;
  if (!StrKey.isValidEd25519PublicKey(account) && !StrKey.isValidContract(account)) throw new Error(`${account} is not a Stellar account (G..., 56 characters) or a contract address (C...)`);
  const sources = (["contract", "instance", "reference", "snapshot"] as const).filter((n) => (n === "reference" ? a.reference : a[n] !== undefined));
  if (sources.length > 1) throw new Error(`give one instance: ${sources.map((n) => `--${n}`).join(" and ")} name different things`);
  if (a.token !== undefined && a.contract === undefined) throw new Error("--token goes with --contract: an instance file or a snapshot names its own token");
  if (a.recorded && a.snapshot !== undefined) throw new Error("--recorded reads site/data/archive.js: a --snapshot is already a recorded file");
  return { account, ...a };
}

/** The record site/data/archive.js keeps of `contract`, as a verifier snapshot. */
function recordedSnapshot(root: string, contract: string): { snapshot: Snapshot } | { missing: string } {
  const path = join(root, RECORD_PATH);
  if (!existsSync(path)) return { missing: `no ${RECORD_PATH} in this checkout` };
  let record: InstanceRecord | undefined;
  try {
    const archive = archiveFromScript(readFileSync(path, "utf8"));
    record = archive.reference.record?.contract === contract ? archive.reference.record : archive.records[contract];
  } catch (err) {
    return { missing: `${RECORD_PATH}: ${errorMessage(err)}` };
  }
  if (!record) return { missing: `${RECORD_PATH} holds no record of ${contract}` };
  if (!record.snapshot) return { missing: `${RECORD_PATH} keeps ${contract} as the event trail of an older build, without the transfers its scopes named: this lookup cannot answer from it` };
  return { snapshot: record.snapshot };
}

export async function runHolder(a: HolderArgs, d: HolderDeps): Promise<number> {
  const head: string[] = [];
  let s: Snapshot;
  let source: "live" | "recorded" | "snapshot";
  let networkError: string | undefined;
  if (a.snapshot) {
    try {
      s = parseSnapshot(readFileSync(a.snapshot, "utf8"), a.snapshot);
    } catch (err) {
      d.out(errorMessage(err));
      return 2;
    }
    source = "snapshot";
    head.push(bold("Countersign holder lookup") + dim(" (recorded snapshot, no network)"));
    head.push(`instance ${s.contract} as recorded at ledger ${s.ledger} (${s.takenAt}) in ${a.snapshot}: worth what that file is worth`);
  } else {
    const r = await resolveInstance(a, d);
    if ("missing" in r) {
      d.out(r.missing);
      return 2;
    }
    let live: Snapshot | null = null;
    if (!a.recorded) {
      try {
        live = await liveSnapshot(r.info, d);
      } catch (err) {
        networkError = errorMessage(err);
      }
    }
    if (live) {
      s = live;
      source = "live";
      head.push(bold("Countersign holder lookup") + dim(" (read-only: testnet RPC, signs nothing)"));
      head.push(`instance ${s.contract} (${r.source}), ledger ${s.ledger} at ${s.takenAt}`);
    } else {
      const rec = recordedSnapshot(d.root, r.info.contract);
      if ("missing" in rec) {
        if (networkError !== undefined) d.out(`the testnet could not be read (${networkError})`);
        d.out(`${rec.missing}: nothing to answer from`);
        return 1;
      }
      s = rec.snapshot;
      source = "recorded";
      head.push(bold("Countersign holder lookup") + dim(" (recorded data, no network)"));
      if (networkError !== undefined) head.push(yellow(`the testnet could not be read (${networkError}): answering from the record in the repository`));
      head.push(`instance ${s.contract} (${r.source}) as recorded at ledger ${s.ledger} (${s.takenAt}) in ${RECORD_PATH}; a warrant opened after that ledger is not in this answer`);
    }
  }
  const answer: HolderAnswer = holderLookup(s, a.account);
  const code = answer.unread.length > 0 || answer.named.some((w) => w.refusedGaps.length > 0) ? INCOMPLETE : 0;
  if (a.json) {
    d.out(JSON.stringify({ source, ...(source === "recorded" ? { recordedIn: RECORD_PATH } : {}), ...(source === "snapshot" ? { recordedIn: a.snapshot } : {}), ...(networkError !== undefined ? { networkError } : {}), answer }, null, 2));
    return code;
  }
  for (const l of head) d.out(l);
  d.out(`account ${a.account}`);
  d.out(dim(`  ${answer.warrants} warrant(s) on this instance, ${answer.revealed} with a revealed scope; sender and receiver come from the transfer events of token ${s.token || "(none named: no transfer was read)"}`));
  d.out("");
  for (const l of holderLines(answer)) d.out(l);
  // The published requests about this account, or that name one of its transfers.
  const mine = new Set(answer.named.map((x) => x.id));
  for (const g of requestsOf(s.warrants).groups.filter((x) => x.statement.account === a.account || partIds(x).some((id) => mine.has(id)))) {
    const seen = s.requests?.find((x) => x.statement === g.text);
    d.out("");
    d.out(bold(requestTitle(g)));
    for (const l of requestChecks(s, g, seen?.read ?? null, seen?.why ? { unread: seen.why } : {})) d.out(checkLine(l));
  }
  return code;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]!.replace(/^\/\*\*?|^ \* ?/gm, "")}\n`);
    return;
  }
  let a: HolderArgs;
  try {
    a = parseHolderArgs(argv);
  } catch (err) {
    process.stderr.write(`${errorMessage(err)}\n`);
    process.exitCode = 2;
    return;
  }
  process.exitCode = await runHolder(a, liveDeps());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    process.stderr.write(`error: ${errorMessage(err)}\n`);
    process.exitCode = 1;
  });
}

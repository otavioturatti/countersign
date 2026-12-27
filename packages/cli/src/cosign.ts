/**
 * npm run cosign -- <file>: the second signature of a joint account, on its
 * own computer.
 *
 *   npm run cosign -- init [--identity <folder>]        make this party's key
 *   npm run cosign -- <file> [--identity <folder|file>] show the call, ask, sign, and send it
 *                     [--show] [--yes]
 *
 * The file comes from `npm run authority -- <command> --handoff <file>`. What
 * is shown is read from the transaction inside it, never from its note.
 */

import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Keypair } from "@stellar/stellar-sdk";
import {
  addSignature,
  cosignFileText,
  describeCall,
  errorMessage,
  explorerTx,
  instancePath,
  loadInstance,
  parseCosignFile,
  readAccountSigners,
  rpcServer,
  signedBy,
  submitCosigned,
  waitForCosigned,
  type AccountSigners,
  type HandOff,
  type TxPort,
} from "@warrant/chain";

import { one, parseCommandLine } from "./args.js";
import { readSecretJson, warrantHome, writeSecretJson } from "./store.js";

export const HANDOFF_LIMITS = `Limits of a hand-off:
  - The transaction holds the account's next sequence number: any other transaction the
    account sends meanwhile makes the file useless, and the command must be run again.
  - Its resources and fee were simulated when the file was made. If the contract's state
    changes before it is sent, it can fail in a ledger: the fee is paid, the sequence
    number is used, and the command must be run again.
  - It has a time bound (--handoff-for, 1 hour by default). After it the network refuses it.
  - For open, the notice and expiry dates are fixed when the file is made: choose them
    longer than the hand-off.`;

const HELP = `Warrant co-signing (testnet only): the other signature of a joint account
  npm run cosign -- init [--identity <folder>]
                        make this party's key, in <folder>/cosigner.json (default: WARRANT_HOME or
                        ~/.warrant, mode 600), and print its public half. The key needs no funded account
  npm run cosign -- <file> [--identity <folder or JSON file with stellarSecret>] [--show] [--yes]
                        show what the transaction does, ask, add this signature and send it;
                        --show stops before signing, --yes answers the question
The file holds no secret key. With more signatures still needed, it is updated for the next party.
A warrant's transfers and order are sealed: open_warrant shows only their hashes, the dates and the
account. Get the order and the list of transfers from the requester by another channel before signing.
${HANDOFF_LIMITS}`;

type Say = (line: string) => void;

interface CosignerFile {
  version: 1;
  stellarSecret: string;
  createdAt: string;
}

/** This party's signing key, made once in <home>/cosigner.json; later calls return the same one. */
export function createCosigner(home: string): Keypair {
  const path = join(home, "cosigner.json");
  const have = readSecretJson<CosignerFile>(path);
  if (have) return Keypair.fromSecret(have.stellarSecret);
  const f: CosignerFile = { version: 1, stellarSecret: Keypair.random().secret(), createdAt: new Date().toISOString() };
  writeSecretJson(path, f);
  return Keypair.fromSecret(f.stellarSecret);
}

function loadKey(where: string): Keypair {
  const path = existsSync(where) && statSync(where).isFile() ? where : join(where, "cosigner.json");
  const f = readSecretJson<{ stellarSecret?: unknown }>(path);
  if (!f) throw new Error(`no signing key in ${path}: run npm run cosign -- init --identity <folder>`);
  if (typeof f.stellarSecret !== "string") throw new Error(`${path} holds no readable stellarSecret`);
  return Keypair.fromSecret(f.stellarSecret);
}

/** trail.json, trail-2.json, trail-3.json: a command that sends several transactions hands off one file for each. */
export function handoffPath(path: string, n: number): string {
  if (n === 1) return path;
  const ext = extname(path);
  return `${path.slice(0, path.length - ext.length)}-${n}${ext}`;
}

/** The first party's side: writes the signed transaction to `path`, says what to do with it, and waits until it is in a ledger. */
export function fileHandOff(path: string, say: Say, port: Pick<TxPort, "getTransaction"> = rpcServer(), pollMs?: number): HandOff {
  let n = 0;
  return async (tx, method) => {
    const file = handoffPath(path, (n += 1));
    writeFileSync(file, cosignFileText(tx, `${method}: signed by one party, waiting for the other`));
    say(`${method}: signed here and written to ${file}, not sent. Send the file to the other party, who runs:`);
    say(`  npm run cosign -- ${file} --identity <their folder>`);
    say(`  waiting for it until ${new Date(Number(tx.timeBounds!.maxTime) * 1000).toISOString()}; keep this command running, it finishes the work afterwards`);
    return waitForCosigned(tx, port, pollMs);
  };
}

export interface CosignDeps {
  say: Say;
  /** Where the key is without --identity. */
  home: string;
  /** The contract of this computer's instance file, when it has one. */
  instanceContract: string | null;
  readSigners: (account: string) => Promise<AccountSigners>;
  port: Pick<TxPort, "sendTransaction" | "getTransaction">;
  /** Asks a yes/no question; null without a terminal. */
  confirm: ((question: string) => Promise<boolean>) | null;
}

export async function runCosign(argv: string[], d: CosignDeps): Promise<number> {
  const p = parseCommandLine(argv, ["show", "yes"]);
  if (p.command === "help") {
    d.say(HELP);
    return 0;
  }
  for (const k of Object.keys(p.opts)) if (!["show", "yes", "identity"].includes(k)) throw new Error(`unknown option --${k} (npm run cosign -- --help)`);
  const identity = resolve(one(p, "identity") ?? d.home);
  if (p.command === "init") {
    d.say(`co-signing key (public): ${createCosigner(identity).publicKey()}`);
    d.say("  the account's owner adds it with: npm run authority -- joint --cosigner <that key>");
    return 0;
  }
  const file = p.command;
  if (!existsSync(file)) throw new Error(`no file ${file} (npm run cosign -- --help)`);
  const tx = parseCosignFile(readFileSync(file, "utf8"));
  const call = describeCall(tx);
  const a = await d.readSigners(call.account);
  const have = signedBy(tx, a);
  d.say(`account   ${call.account}`);
  d.say(`contract  ${call.contract}`);
  if (d.instanceContract !== null && d.instanceContract !== call.contract) d.say(`  WARNING: this is not the instance of this computer's instance file (${d.instanceContract})`);
  d.say(`call      ${call.method}(${call.args.map((x) => (x.length > 130 ? `${x.slice(0, 64)}... (${x.length} characters)` : x)).join(", ")})`);
  d.say(`valid     until ${new Date(call.expiresAt * 1000).toISOString()}`);
  d.say(`signed    by ${have.keys.join(", ") || "nobody the account knows"}: weight ${have.weight} of ${a.thresholds.medium}`);
  if (p.opts.show) return 0;
  if (Date.now() / 1000 > call.expiresAt) throw new Error("its time bound passed: ask for a new file");
  const key = loadKey(identity);
  if (!p.opts.yes) {
    if (!d.confirm) throw new Error("no terminal to ask on: check the call with --show, then give --yes");
    if (!(await d.confirm(`Sign this as ${key.publicKey()}? [y/N] `))) {
      d.say("nothing was signed");
      return 1;
    }
  }
  const r = addSignature(tx, key, a);
  if (!r.ready) {
    writeFileSync(file, cosignFileText(tx, `${call.method}: more signatures needed`));
    d.say(`signed; weight ${r.have} of ${r.needed}: ${file} was updated for the next party, nothing was sent`);
    return 0;
  }
  const sent = await submitCosigned(tx, call.method, d.port);
  d.say(`signed and sent: ${call.method} is in ledger ${sent.ledger}`);
  d.say(`  ${explorerTx(sent.hash)}`);
  return 0;
}

/** The network and this computer's files. */
export function liveCosignDeps(say: Say): CosignDeps {
  let contract: string | null = null;
  try {
    const inst = loadInstance(instancePath(process.env, fileURLToPath(new URL("../../..", import.meta.url))));
    if (inst.deployed) contract = inst.contract;
  } catch {
    // no instance file: nothing to compare with
  }
  return {
    say,
    home: warrantHome(),
    instanceContract: contract,
    readSigners: (account) => readAccountSigners(account),
    port: rpcServer(),
    confirm: process.stdin.isTTY
      ? async (question) => {
          const rl = createInterface({ input: process.stdin, output: process.stdout });
          try {
            return /^y(es)?$/i.test((await rl.question(question)).trim());
          } finally {
            rl.close();
          }
        }
      : null,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCosign(process.argv.slice(2), liveCosignDeps((l) => process.stdout.write(`${l}\n`))).then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      process.stderr.write(`error: ${errorMessage(err)}\n`);
      process.exitCode = 1;
    },
  );
}

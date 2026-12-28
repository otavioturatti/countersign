/**
 * --help, -h and unknown options for the scripts that sign and send testnet
 * transactions: asking for help, or mistyping an option, must never start a
 * run. A script calls `commandLine` before anything else it does. The help is
 * the comment at the head of the script's own file. No dependency, so any
 * script of the repository can use it.
 */

import { readFileSync, writeSync } from "node:fs";

export interface Accepts {
  /** Options that take no value. */
  flags?: string[];
  /** Options followed by their value (`--name value` or `--name=value`). */
  values?: string[];
  /** How many plain words the command takes (0 by default). */
  words?: number;
}

export type Line = { kind: "help" } | { kind: "bad"; message: string } | { kind: "run"; words: string[] };

/** What the arguments ask for. `command` is the npm script, for the error's hint. */
export function readLine(argv: string[], command: string, o: Accepts = {}): Line {
  const words: string[] = [];
  const bad = (what: string): Line => ({ kind: "bad", message: `${what} (npm run ${command} -- --help)` });
  if (argv.includes("--help") || argv.includes("-h")) return { kind: "help" };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (!a.startsWith("-")) {
      words.push(a);
      if (words.length > (o.words ?? 0)) return bad(`unexpected argument ${a}`);
      continue;
    }
    const name = a.split("=")[0]!;
    if (o.values?.includes(name)) {
      const v = a.includes("=") ? a.slice(name.length + 1) : argv[(i += 1)];
      if (!v || v.startsWith("--")) return bad(`${name} needs a value`);
    } else if (!o.flags?.includes(a)) return bad(`unknown option ${a}`);
  }
  return { kind: "run", words };
}

/** The comment at the head of a script, and the options it takes. */
export function usage(url: string, o: Accepts = {}): string {
  const head = readFileSync(new URL(url), "utf8").split("*/")[0]!.replace(/\r/g, "").replace(/^\/\*\*?\n?|^ \* ?/gm, "").trimEnd();
  const options = [...(o.flags ?? []), ...(o.values ?? []).map((v) => `${v} <value>`), "--help, -h"];
  return `${head}\n\nA run works on the Stellar testnet and may send transactions there; this help sent none.\nOptions: ${options.join("; ")}\n`;
}

/** Prints the help (exit 0) or the error (exit 2) and ends the process, or returns when the arguments are ones the script takes. */
export function commandLine(url: string, command: string, o: Accepts = {}, argv = process.argv.slice(2)): void {
  const l = readLine(argv, command, o);
  if (l.kind === "run") return;
  // Written at once: process.exit would cut an asynchronous write to a pipe.
  if (l.kind === "help") writeSync(1, usage(url, o));
  else writeSync(2, `error: ${l.message}\n`);
  process.exit(l.kind === "help" ? 0 : 2);
}

/** Runs the guardian command (npm run guardian) as its own process, and reads its public output. */

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

import { REPO_ROOT } from "../infra.js";
import { Stop } from "./wait.js";

/** The code that `review <id>` shows for `approve <id> --confirm <code>`. */
export const confirmCode = (line: string, id: number): string | undefined => new RegExp(`approve ${id} --confirm ([0-9a-f]{8})\\b`).exec(line)?.[1];

export const hashesIn = (line: string): string[] => [...line.matchAll(/stellar\.expert\/explorer\/testnet\/tx\/([0-9a-f]{64})/g)].map((m) => m[1]!);

/** Whether a line holds a Stellar secret key. The command never prints one; this keeps a mistake out of a public log. */
export const holdsSecret = (line: string): boolean => /S[A-Z2-7]{55}/.test(line);

export interface CommandResult {
  code: number;
  lines: string[];
}

/** One guardian command with this machine's folder; its lines go to `say` as they come, never at the start of a line. */
export function guardianCommand(args: string[], env: NodeJS.ProcessEnv, say: (line: string) => void): Promise<CommandResult> {
  say(`$ npm run guardian -- ${args.join(" ")}`);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "packages/guardian/src/main.ts", ...args], { cwd: REPO_ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
    const lines: string[] = [];
    let leaked = false;
    for (const stream of [child.stdout, child.stderr]) {
      createInterface({ input: stream }).on("line", (line) => {
        if (holdsSecret(line)) {
          leaked = true;
          child.kill();
          return;
        }
        if (!line.trim()) return;
        lines.push(line);
        say(`  | ${line.trimEnd()}`);
      });
    }
    child.on("error", reject);
    child.on("close", (code) => (leaked ? reject(new Stop("a line of the guardian command held a secret key; it was not printed, and this machine stops")) : resolve({ code: code ?? 1, lines })));
  });
}

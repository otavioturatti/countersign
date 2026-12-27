/** What every role of the three-machines run starts from: the run, this computer, its throwaway folder. */

import { arch, release, tmpdir } from "node:os";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

import { Operation, type Keypair } from "@stellar/stellar-sdk";
import { accountExists, errorMessage, explorerAccount, fundWithFriendbot, submitClassic } from "@warrant/chain";

import { boardKeypair, plain, runLabel, type RunId } from "./board.js";
import { again } from "./wait.js";

export interface Machine {
  run: RunId;
  /** The board's account: its key is public, derived from the run. */
  board: Keypair;
  os: string;
  /** A fresh folder of this computer, deleted when the role ends. */
  dir: string;
  say: (line: string) => void;
  /** When this role began (ms): the deadline for the other machines counts from here. */
  startedAt: number;
  /** Tells the other machines why this one stopped, once it has an account to say it from. */
  onFailure?: (why: string) => Promise<void>;
}

type Env = Record<string, string | undefined>;
const NAMES: Partial<Record<NodeJS.Platform, string>> = { linux: "Linux", darwin: "macOS", win32: "Windows" };

/** The operating system in a few words: the runner's own names on GitHub, Node's elsewhere. */
export function systemName(env: Env = process.env): string {
  const name = `${env.RUNNER_OS ?? NAMES[process.platform] ?? process.platform} ${env.RUNNER_ARCH ?? arch()}`;
  return plain(env.ImageOS ? `${name} image ${env.ImageOS} ${env.ImageVersion ?? ""}` : `${name} release ${release()}`);
}

export function machine(run: RunId, say: Machine["say"], env: Env = process.env): Machine {
  return { run, board: boardKeypair(runLabel(run)), os: systemName(env), dir: mkdtempSync(join(env.RUNNER_TEMP ?? tmpdir(), "warrant-machine-")), say, startedAt: Date.now() };
}

export const cleanUp = (m: Machine): void => rmSync(m.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

export function header(m: Machine, role: string): void {
  m.say(`ROLE ${role}`);
  m.say(`OPERATING SYSTEM ${m.os}; Node ${process.version}`);
  m.say(`RUN ${runLabel(m.run)}`);
  m.say(`BOARD ${m.board.publicKey()} (its key is derived from the run's public name: anyone can write to it, nobody trusts it)`);
  m.say(`  ${explorerAccount(m.board.publicKey())}`);
}

/**
 * An account with testnet XLM: Friendbot, again after growing pauses, or, when
 * Friendbot turns this computer away, the board's account, which another
 * machine may have funded and whose key is public.
 */
export async function fund(m: Machine, address: string): Promise<void> {
  await again(`funding ${address}`, async () => {
    try {
      await fundWithFriendbot(address);
    } catch (err) {
      if (address === m.board.publicKey() || !(await accountExists(m.board.publicKey()))) throw err;
      m.say(`Friendbot: ${errorMessage(err)}; asking the board's account instead`);
      await submitClassic(m.board, [Operation.createAccount({ destination: address, startingBalance: "2000" })], "create the account from the board");
    }
  }, m.say, 8);
}

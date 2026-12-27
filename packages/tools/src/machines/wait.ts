/** Waiting for another machine through the testnet: every wait ends, and says what it was for. */

import { errorMessage } from "@warrant/chain";

/** What another try cannot change: a wait stops at once. */
export class Stop extends Error {}

export interface WaitOptions {
  timeoutMs: number;
  everyMs?: number;
  say: (line: string) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const minutes = (ms: number): string => `${Math.round(ms / 6000) / 10} min`;

/** Probes until the answer is not null. A failed read is not an answer: it is tried again, and named if the time runs out. */
export async function until<T>(what: string, probe: () => Promise<T | null>, o: WaitOptions): Promise<T> {
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? pause;
  const start = now();
  let told = start;
  let last = "";
  for (;;) {
    try {
      const v = await probe();
      if (v !== null) return v;
      last = "";
    } catch (err) {
      if (err instanceof Stop) throw err;
      last = errorMessage(err);
    }
    const waited = now() - start;
    if (waited >= o.timeoutMs) throw new Stop(`waited ${minutes(waited)} for ${what}, and it did not come${last ? ` (last answer: ${last})` : ""}`);
    if (now() - told >= 60_000) {
      told = now();
      o.say(`still waiting for ${what} (${minutes(waited)} of at most ${minutes(o.timeoutMs)})${last ? `; last answer: ${last}` : ""}`);
    }
    await sleep(o.everyMs ?? 5000);
  }
}

/** Runs a step again after a growing pause, for calls that have no retry of their own and do no harm twice. */
export async function again<T>(what: string, step: () => Promise<T>, say: (line: string) => void, attempts = 5, baseMs = 5000): Promise<T> {
  for (let i = 1; ; i += 1) {
    try {
      return await step();
    } catch (err) {
      if (err instanceof Stop || i >= attempts) throw err instanceof Stop ? err : new Error(`${what}: ${errorMessage(err)} (after ${i} attempts)`);
      const ms = Math.min(60_000, baseMs * 2 ** (i - 1)) + Math.floor(Math.random() * 1000);
      say(`${what}: ${errorMessage(err)}; trying again in ${Math.round(ms / 1000)} s`);
      await pause(ms);
    }
  }
}

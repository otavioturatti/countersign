/**
 * The rendezvous ends: a machine that never announces itself (GitHub may give
 * a job no runner and cancel it after 15 minutes, with no log) must not keep
 * the others waiting.
 */

import { errorMessage } from "@warrant/chain";

import { Stop, until, type WaitOptions } from "./wait.js";

/**
 * Minutes from a role's own start until every machine must have announced
 * itself: the 15 that GitHub keeps a job without a runner, and 7 to install
 * and get an account (in the recorded run that took under 2 on each system).
 */
export const ARRIVAL_MINUTES = 22;
export const ADVICE = "To try again, re-run all jobs, not only the failed ones: every attempt is a new run, with new accounts.";

export function arrivalMs(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.WARRANT_ARRIVAL_MINUTES ?? ARRIVAL_MINUTES);
  if (!(n > 0)) throw new Error("WARRANT_ARRIVAL_MINUTES needs a number of minutes");
  return n * 60_000;
}

/** Waits until `look` finds every role. `startedAt`: when this machine's own role began. `check`: what stops the wait earlier. */
export async function allArrived<T>(roles: readonly string[], look: (role: string) => Promise<T | null>, o: WaitOptions & { startedAt: number; check?: () => Promise<void> }): Promise<Map<string, T>> {
  const now = o.now ?? Date.now;
  const found = new Map<string, T>();
  const probe = async (): Promise<Map<string, T> | null> => {
    const unread = new Map<string, string>();
    for (const role of roles) {
      if (found.has(role)) continue;
      try {
        const v = await look(role);
        if (v !== null) found.set(role, v);
      } catch (err) {
        if (err instanceof Stop) throw err;
        unread.set(role, errorMessage(err));
      }
    }
    if (found.size === roles.length) return new Map(roles.map((r) => [r, found.get(r)!]));
    if (now() - o.startedAt >= o.timeoutMs) {
      const waited = `${Math.round(o.timeoutMs / 60_000)} min after this machine started`;
      const missing = roles.filter((r) => !found.has(r) && !unread.has(r));
      const why = [
        ...(missing.length ? [`${missing.join(" and ")} never arrived (no announcement on the testnet ${waited})`] : []),
        ...[...unread].map(([r, e]) => `the announcement of ${r} could not be read ${waited} (${e})`),
      ];
      throw new Stop(why.join("; "));
    }
    await o.check?.();
    return null;
  };
  // The deadline above ends the wait: it counts from the role's start, not from here.
  return until("the other machines", probe, { ...o, timeoutMs: o.timeoutMs + 60_000 });
}

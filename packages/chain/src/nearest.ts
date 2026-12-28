/** The option a mistyped one was meant to be, for the error that refuses it. */

/** Slips between two words: a letter added, lost or changed, or two neighbours swapped, count one each. */
function slips(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i += 1)
    for (let j = 1; j <= b.length; j += 1) {
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  return d[a.length]![b.length]!;
}

/** The closest of `options` to `name` (both without the dashes), or null when none is close: at most two slips and a third of the word, or its beginning. */
export function nearestOption(name: string, options: readonly string[]): string | null {
  const near = options
    .map((o) => ({ o, n: slips(name, o) }))
    .filter(({ o, n }) => n <= Math.min(2, Math.max(1, Math.floor(name.length / 3))) || (name.length >= 3 && o.startsWith(name)))
    .sort((x, y) => x.n - y.n);
  return near[0]?.o ?? null;
}

/** ": did you mean --expires?", or nothing. */
export function didYouMean(name: string, options: readonly string[]): string {
  const near = nearestOption(name, options);
  return near === null ? "" : `: did you mean --${near}?`;
}

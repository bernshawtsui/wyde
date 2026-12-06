/**
 * Fuzzy matching for quick-open: the query's characters must appear in the
 * candidate in order, not necessarily next to each other.
 */

export interface FuzzyMatch {
  /** Higher is better. Only meaningful relative to other matches. */
  score: number;
  /** Indices in the candidate of the matched characters, ascending. */
  positions: number[];
}

function isBoundary(text: string, i: number): boolean {
  if (i === 0) return true;
  const prev = text[i - 1];
  if ("/\\_-. ".includes(prev)) return true;
  // camelCase: a capital after a lowercase letter starts a word.
  const c = text[i];
  return prev === prev.toLowerCase() && c !== c.toLowerCase();
}

/**
 * Match `query` against `text`, ignoring case and spaces in the query.
 * Returns null when the characters don't all appear in order.
 *
 * Runs of adjacent characters, starts of words and matches inside the file
 * name (after the last `/`) score higher, so `tabc` finds `TabContent.tsx`
 * ahead of `static/table.css`.
 */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = query.replace(/\s+/g, "").toLowerCase();
  if (!q) return { score: 0, positions: [] };
  const lower = text.toLowerCase();
  const nameStart = text.lastIndexOf("/") + 1;

  // A plain substring is what people mostly type; prefer it outright, and
  // prefer one in the file name over one in a directory.
  const inName = lower.indexOf(q, nameStart);
  const whole = inName >= 0 ? inName : lower.indexOf(q);
  if (whole >= 0) {
    let score = 1000 + q.length * 10 - (text.length - q.length) * 0.1;
    if (whole >= nameStart) score += 200;
    if (isBoundary(text, whole)) score += 100;
    return {
      score,
      positions: Array.from({ length: q.length }, (_, k) => whole + k),
    };
  }

  // Otherwise walk the text taking each query character in turn. Jumping
  // ahead to word starts gives the nicest matches but can overshoot, so the
  // plain leftmost walk — which finds a match whenever one exists — is
  // always tried too.
  const walk = (start: number, preferWordStarts: boolean) => {
    const positions: number[] = [];
    let score = 0;
    let from = start;
    for (let k = 0; k < q.length; k++) {
      const prev = positions[k - 1];
      let at = lower.indexOf(q[k], from);
      if (at < 0) return null;
      if (preferWordStarts && at !== prev + 1 && !isBoundary(text, at)) {
        for (let i = at; i >= 0; i = lower.indexOf(q[k], i + 1)) {
          if (isBoundary(text, i)) {
            at = i;
            break;
          }
        }
      }
      if (prev !== undefined && at === prev + 1) score += 15;
      else if (isBoundary(text, at)) score += 10;
      else score += 1;
      if (prev !== undefined) score -= Math.min(5, (at - prev - 1) * 0.5);
      if (at >= nameStart) score += 3;
      positions.push(at);
      from = at + 1;
    }
    return { score: score - text.length * 0.05, positions };
  };

  let best: FuzzyMatch | null = null;
  for (const candidate of [
    walk(nameStart, true),
    walk(0, true),
    walk(0, false),
  ]) {
    if (candidate && (!best || candidate.score > best.score)) best = candidate;
  }
  return best;
}

export interface Ranked<T> {
  item: T;
  match: FuzzyMatch;
}

/** The best `limit` matches, best first. An empty query keeps the order. */
export function fuzzyRank<T>(
  query: string,
  items: readonly T[],
  textOf: (item: T) => string,
  limit: number
): Ranked<T>[] {
  const ranked: Ranked<T>[] = [];
  for (const item of items) {
    const match = fuzzyMatch(query, textOf(item));
    if (match) ranked.push({ item, match });
  }
  if (query.trim()) ranked.sort((a, b) => b.match.score - a.match.score);
  return ranked.slice(0, limit);
}

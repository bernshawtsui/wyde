/** Narrowest a column is ever auto-sized to. */
export const AUTO_MIN_WIDTH = 56;
/**
 * Widest an auto-sized column gets while the table is competing for room.
 * Longer content wraps; columns only grow past this when the pane has space
 * left over.
 */
export const AUTO_CAP_WIDTH = 380;
/**
 * How far a wrapping column may be squeezed to spare the reader a horizontal
 * scrollbar — unless its longest unbreakable word needs more.
 */
export const SHRINK_FLOOR_WIDTH = 200;
/** Upper bound for double-click "fit this column to its content". */
export const AUTO_FIT_MAX_WIDTH = 900;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Turn each column's natural (unwrapped) content width into a display width.
 *
 * Short columns get exactly what they need. Long columns are capped at
 * {@link AUTO_CAP_WIDTH} so one paragraph-sized cell can't push the rest of
 * the table off screen. If the capped table is narrower than `available`,
 * the spare room is poured into the capped columns, smallest appetite first,
 * so a column that needed only slightly more than the cap stops wrapping
 * before a paragraph column gets any wider.
 *
 * If the capped table is wider than `available`, the widest columns are
 * squeezed — never below {@link SHRINK_FLOOR_WIDTH} or their longest word
 * (`minContent`) — when that is enough to make the whole table fit. When it
 * isn't, scrolling is unavoidable, so the comfortable widths are kept.
 */
export function fitColumnWidths(
  natural: readonly number[],
  available: number,
  minContent: readonly number[] = []
): number[] {
  const widths = natural.map((n) =>
    clamp(Math.ceil(n), AUTO_MIN_WIDTH, AUTO_CAP_WIDTH)
  );
  const total = widths.reduce((sum, w) => sum + w, 0);
  const room = Math.floor(available);
  if (total > room) return shrinkToFit(widths, room, minContent);
  const spare = room - total;
  const hungry = natural
    .map((n, i) => ({ i, want: Math.ceil(n) - widths[i] }))
    .filter((c) => c.want > 0)
    .sort((a, b) => a.want - b.want);
  if (spare <= 0 || hungry.length === 0) return widths;

  // Water-fill: raise every hungry column by the same amount until the
  // smallest one is satisfied, then continue with the rest.
  let remaining = spare;
  let granted = 0;
  for (let k = 0; k < hungry.length; k++) {
    const need = hungry[k].want - granted;
    if (need <= 0) continue;
    const stillHungry = hungry.length - k;
    const step = Math.min(need, Math.floor(remaining / stillHungry));
    if (step <= 0) break;
    for (let j = k; j < hungry.length; j++) widths[hungry[j].i] += step;
    granted += step;
    remaining -= step * stillHungry;
    if (step < need) break;
  }
  return widths;
}

function shrinkToFit(
  widths: number[],
  room: number,
  minContent: readonly number[]
): number[] {
  const floors = widths.map((w, i) =>
    Math.min(w, Math.max(SHRINK_FLOOR_WIDTH, Math.ceil(minContent[i] ?? 0)))
  );
  const at = (ceiling: number) =>
    widths.map((w, i) => Math.max(floors[i], Math.min(w, ceiling)));
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  if (sum(floors) > room) return widths;
  // Lower one shared ceiling until the table fits: the widest columns give
  // way first, and none ends up narrower than a column that started
  // narrower than it.
  let lo = 0;
  let hi = Math.max(...widths);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (sum(at(mid)) <= room) lo = mid;
    else hi = mid - 1;
  }
  return at(lo);
}

/** Width for a single column asked to fit its content exactly. */
export function fitSingleColumn(natural: number): number {
  return clamp(Math.ceil(natural), AUTO_MIN_WIDTH, AUTO_FIT_MAX_WIDTH);
}

/**
 * Ordering for click-to-sort table columns. View only: nothing here touches
 * the file.
 */

export type SortDirection = "asc" | "desc";

/**
 * Read a cell as a number if the whole cell is one: `1,204`, `-3.5`, `42%`,
 * `$1,200.50`, `1e-3`. Anything with other text in it (`v2`, `3 days`,
 * `2026-01-05`) is not a number and sorts as text.
 */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/−/g, "-");
  if (!/\d/.test(t)) return null;
  const m =
    /^([-+]?)[$€£¥]?\s?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(e[-+]?\d+)?\s?%?$/i.exec(
      t
    );
  if (!m) return null;
  const value = Number(m[2].replace(/,/g, "") + (m[3] ?? ""));
  if (!Number.isFinite(value)) return null;
  return m[1] === "-" ? -value : value;
}

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

/**
 * The order in which to show rows so that `values` (one cell per row) is
 * sorted. Returns row indices.
 *
 * A column whose every filled cell is a number sorts numerically; otherwise
 * it sorts as text, with digit runs compared by value so `v2` comes before
 * `v10` and ISO dates fall in date order. Empty cells go last in either
 * direction, and rows that compare equal keep their original order.
 */
export function sortOrder(
  values: readonly string[],
  direction: SortDirection
): number[] {
  const texts = values.map((v) => v.trim());
  const numbers = texts.map(parseNumber);
  const numeric = texts.every((t, i) => t === "" || numbers[i] !== null);
  const sign = direction === "asc" ? 1 : -1;
  return texts
    .map((_, i) => i)
    .sort((a, b) => {
      const emptyA = texts[a] === "";
      const emptyB = texts[b] === "";
      if (emptyA || emptyB) return emptyA === emptyB ? a - b : emptyA ? 1 : -1;
      const cmp = numeric
        ? (numbers[a] as number) - (numbers[b] as number)
        : collator.compare(texts[a], texts[b]);
      return cmp !== 0 ? sign * cmp : a - b;
    });
}

import { visit } from "unist-util-visit";

/**
 * A stable name for each table in a document, so saved column widths and
 * view settings follow the table rather than its position in the file.
 *
 * The key is the header row's text plus a counter for tables that share the
 * same headers: editing text above a table, or the table's own rows, leaves
 * it alone. Renaming a column gives the table a new key — its saved widths
 * would no longer line up anyway.
 */

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function textOf(node: HastNode): string {
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(textOf).join("");
}

function firstRow(node: HastNode): HastNode | null {
  for (const child of node.children ?? []) {
    if (child.type !== "element") continue;
    if (child.tagName === "tr") return child;
    if (child.tagName === "table") continue; // a nested table has its own
    const found = firstRow(child);
    if (found) return found;
  }
  return null;
}

/** The header cells' text, joined so that ["a b", "c"] ≠ ["a", "b c"]. */
export function headerSignature(table: HastNode): string {
  const row = firstRow(table);
  if (!row) return "";
  return (row.children ?? [])
    .filter((c) => c.type === "element")
    .map((c) => textOf(c).trim().replace(/\s+/g, " "))
    .join("\u001f");
}

/** FNV-1a, as 8 hex digits. Short keys keep the saved state small. */
export function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function tableKey(signature: string, occurrence: number): string {
  return `${hashText(signature)}-${occurrence}`;
}

/** The key of the `occurrence`-th table (from 0) with these header texts. */
export function tableKeyForHeaders(headers: string[], occurrence = 0): string {
  return tableKey(headers.join("\u001f"), occurrence);
}

/** rehype plugin: put each table's key on it as `data-table-key`. */
export function rehypeTableKeys() {
  return (tree: unknown) => {
    const seen = new Map<string, number>();
    visit(tree as never, "element", (node: HastNode) => {
      if (node.tagName !== "table") return;
      const signature = headerSignature(node);
      const occurrence = seen.get(signature) ?? 0;
      seen.set(signature, occurrence + 1);
      node.properties = {
        ...node.properties,
        dataTableKey: tableKey(signature, occurrence),
      };
    });
  };
}

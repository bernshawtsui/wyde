import { describe, expect, it } from "vitest";
import {
  hashText,
  headerSignature,
  rehypeTableKeys,
  tableKey,
  tableKeyForHeaders,
} from "./tableKey";

type Node = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
};

const text = (value: string): Node => ({ type: "text", value });
const el = (tagName: string, ...children: Node[]): Node => ({
  type: "element",
  tagName,
  properties: {},
  children,
});
const table = (headers: (string | Node)[], rows: string[][] = []): Node =>
  el(
    "table",
    text("\n"),
    el(
      "thead",
      el(
        "tr",
        ...headers.map((h) => el("th", typeof h === "string" ? text(h) : h))
      )
    ),
    el(
      "tbody",
      ...rows.map((cells) => el("tr", ...cells.map((c) => el("td", text(c)))))
    )
  );
const keysOf = (...tables: Node[]) => {
  const tree: Node = { type: "root", children: tables };
  rehypeTableKeys()(tree);
  return tables.map((t) => t.properties?.dataTableKey);
};

describe("hashText", () => {
  it("is stable, 8 hex digits, and differs for different text", () => {
    expect(hashText("")).toBe("811c9dc5");
    expect(hashText("a")).toBe("e40c292c");
    expect(hashText("Name\u001fValue")).toMatch(/^[0-9a-f]{8}$/);
    expect(hashText("ab")).not.toBe(hashText("ba"));
  });
});

describe("headerSignature", () => {
  it("joins the header cells' text, including text inside markup", () => {
    const t = table(["Name", el("code", text("id")), "  Two   words "]);
    expect(headerSignature(t)).toBe("Name\u001fid\u001fTwo words");
  });

  it("tells apart headers that only differ in where cells split", () => {
    expect(headerSignature(table(["a b", "c"]))).not.toBe(
      headerSignature(table(["a", "b c"]))
    );
  });

  it("is empty for a table with no rows", () => {
    expect(headerSignature(el("table"))).toBe("");
  });
});

describe("rehypeTableKeys", () => {
  it("matches the key computed from header texts", () => {
    expect(keysOf(table(["Name", "Value"]))).toEqual([
      tableKeyForHeaders(["Name", "Value"]),
    ]);
    expect(tableKeyForHeaders(["Name", "Value"])).toBe(
      tableKey("Name\u001fValue", 0)
    );
  });

  it("does not depend on the rows or on what else is in the document", () => {
    const [alone] = keysOf(table(["id", "note"], [["1", "x"]]));
    const [, later] = keysOf(
      table(["other"]),
      table(
        ["id", "note"],
        [
          ["1", "edited"],
          ["2", "added"],
        ]
      )
    );
    expect(later).toBe(alone);
  });

  it("numbers tables that share the same headers", () => {
    const keys = keysOf(table(["a", "b"]), table(["x"]), table(["a", "b"]));
    expect(keys[0]).toBe(tableKeyForHeaders(["a", "b"], 0));
    expect(keys[2]).toBe(tableKeyForHeaders(["a", "b"], 1));
    expect(new Set(keys).size).toBe(3);
  });

  it("gives a renamed column a new key", () => {
    expect(keysOf(table(["a", "b"]))[0]).not.toBe(keysOf(table(["a", "c"]))[0]);
  });

  it("keys a nested table by its own headers", () => {
    const inner = table(["inner"]);
    const outer = el(
      "table",
      el("tbody", el("tr", el("td", inner), el("td", text("side"))))
    );
    const [outerKey] = keysOf(outer);
    const innerKey = inner.properties?.dataTableKey;
    expect(innerKey).toBe(tableKeyForHeaders(["inner"], 0));
    expect(outerKey).toBe(tableKeyForHeaders(["inner", "side"], 0));
    expect(outerKey).not.toBe(innerKey);
  });
});

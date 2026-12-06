import { describe, expect, it } from "vitest";
import { fuzzyMatch, fuzzyRank } from "./fuzzy";

const matched = (query: string, text: string) => {
  const m = fuzzyMatch(query, text);
  return m ? m.positions.map((i) => text[i]).join("") : null;
};

describe("fuzzyMatch", () => {
  it("matches everything for an empty query", () => {
    expect(fuzzyMatch("", "anything.md")).toEqual({ score: 0, positions: [] });
    expect(fuzzyMatch("   ", "anything.md")).toEqual({
      score: 0,
      positions: [],
    });
  });

  it("requires the characters in order", () => {
    expect(fuzzyMatch("abc", "a-b-c.md")).not.toBeNull();
    expect(fuzzyMatch("cba", "a-b-c.md")).toBeNull();
    expect(fuzzyMatch("xyz", "readme.md")).toBeNull();
    expect(fuzzyMatch("readmee", "readme.md")).toBeNull();
  });

  it("ignores case and spaces in the query", () => {
    expect(matched("READ me", "docs/ReadMe.md")).toBe("ReadMe");
  });

  it("reports the positions it matched, ascending", () => {
    for (const [query, text] of [
      ["tabc", "src/TabContent.tsx"],
      ["apts", "src/app.ts"],
      ["usds", "src/hooks/useDocumentSearch.ts"],
      ["aaa", "banana/a.md"],
    ]) {
      const m = fuzzyMatch(query, text)!;
      expect(m, `${query} in ${text}`).not.toBeNull();
      expect(m.positions).toHaveLength(query.length);
      expect([...m.positions].sort((a, b) => a - b)).toEqual(m.positions);
      expect(new Set(m.positions).size).toBe(m.positions.length);
      expect(matched(query, text)!.toLowerCase()).toBe(query);
    }
  });

  it("finds a match that the word-start preference would skip past", () => {
    // Jumping to the second word's "a" leaves no "b" after it.
    expect(fuzzyMatch("ab", "xab_a")).not.toBeNull();
    expect(fuzzyMatch("abx", "abx_a_b")).not.toBeNull();
    expect(fuzzyMatch("nab", "nab-a")).not.toBeNull();
  });

  it("prefers the file name over a directory", () => {
    const inName = fuzzyMatch("table", "src/table.css")!;
    const inDir = fuzzyMatch("table", "table/index.css")!;
    expect(inName.score).toBeGreaterThan(inDir.score);
    expect(inName.positions[0]).toBe(4);
  });

  it("prefers a whole word over scattered letters", () => {
    expect(fuzzyMatch("setup", "guide/setup.md")!.score).toBeGreaterThan(
      fuzzyMatch("setup", "src/eslint-typed-setup-helper.md")!.score
    );
    expect(fuzzyMatch("setup", "guide/setup.md")!.score).toBeGreaterThan(
      fuzzyMatch("setup", "s/e/t/u/p.md")!.score
    );
  });
});

describe("fuzzyRank", () => {
  const files = [
    "static/table.css",
    "src/TabContent.tsx",
    "src/TabBar.tsx",
    "README.md",
    "src/lib/tableKey.ts",
  ];
  const rank = (query: string, limit = 10) =>
    fuzzyRank(query, files, (f) => f, limit).map((r) => r.item);

  it("keeps the given order for an empty query", () => {
    expect(rank("")).toEqual(files);
    expect(rank("", 2)).toEqual(files.slice(0, 2));
  });

  it("puts the best match first and drops non-matches", () => {
    expect(rank("tabc")[0]).toBe("src/TabContent.tsx");
    expect(rank("readme")).toEqual(["README.md"]);
    expect(rank("zzz")).toEqual([]);
  });

  it("returns at most the limit", () => {
    expect(rank("t", 2)).toHaveLength(2);
  });
});

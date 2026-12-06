import { describe, expect, it } from "vitest";
import { diffSplice, rebaseEdit } from "./rebaseEdit";

describe("diffSplice", () => {
  it("finds the changed middle", () => {
    expect(diffSplice("| a | b |", "| a | xyz |")).toEqual({
      start: 6,
      end: 7,
      text: "xyz",
    });
  });

  it("describes pure insertions and deletions", () => {
    expect(diffSplice("abc", "abXc")).toEqual({ start: 2, end: 2, text: "X" });
    expect(diffSplice("abXc", "abc")).toEqual({ start: 2, end: 3, text: "" });
  });

  it("does not let prefix and suffix overlap on repeated text", () => {
    expect(diffSplice("aaa", "aa")).toEqual({ start: 2, end: 3, text: "" });
  });
});

describe("rebaseEdit", () => {
  const base = "# Title\n\n| a | b |\n| --- | --- |\n| one | two |\n\nTail.\n";
  const mine = base.replace("two", "TWO");

  it("returns the edit unchanged when the file did not change", () => {
    expect(rebaseEdit(base, mine, base)).toBe(mine);
  });

  it("keeps an outside change made after the edited spot", () => {
    const disk = base.replace("Tail.", "Tail, rewritten by another tool.");
    expect(rebaseEdit(base, mine, disk)).toBe(disk.replace("two", "TWO"));
  });

  it("keeps an outside change made before the edited spot, shifting offsets", () => {
    const disk = base.replace("# Title", "# A much longer title");
    const merged = rebaseEdit(base, mine, disk);
    expect(merged).toBe(disk.replace("two", "TWO"));
    expect(merged).toContain("# A much longer title");
  });

  it("handles an outside change that shortens the file before the edit", () => {
    const disk = base.replace("# Title\n\n", "");
    expect(rebaseEdit(base, mine, disk)).toBe(disk.replace("two", "TWO"));
  });

  it("refuses when both sides changed the same text", () => {
    const disk = base.replace("two", "2");
    expect(rebaseEdit(base, mine, disk)).toBeNull();
  });

  it("refuses when the outside change swallowed the edited region", () => {
    expect(rebaseEdit(base, mine, "completely regenerated\n")).toBeNull();
  });

  it("refuses when the two changes sit directly against each other", () => {
    expect(rebaseEdit("ab", "aXb", "abY".replace("ab", "aZb"))).toBeNull();
    expect(rebaseEdit("abcd", "aXcd", "abYd")).toBeNull();
  });

  it("returns the disk text when the 'edit' changed nothing", () => {
    expect(rebaseEdit(base, base, "other")).toBe("other");
  });
});

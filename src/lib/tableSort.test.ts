import { describe, expect, it } from "vitest";
import { parseNumber, sortOrder } from "./tableSort";

describe("parseNumber", () => {
  it("reads cells that are one number", () => {
    expect(parseNumber("42")).toBe(42);
    expect(parseNumber(" -3.5 ")).toBe(-3.5);
    expect(parseNumber("+7")).toBe(7);
    expect(parseNumber("1,204")).toBe(1204);
    expect(parseNumber("1,234,567.89")).toBe(1234567.89);
    expect(parseNumber("42%")).toBe(42);
    expect(parseNumber("$1,200.50")).toBe(1200.5);
    expect(parseNumber("-$5")).toBe(-5);
    expect(parseNumber("1e-3")).toBe(0.001);
    expect(parseNumber(".5")).toBe(0.5);
    expect(parseNumber("−12")).toBe(-12); // typographic minus
  });

  it("leaves text with digits in it as text", () => {
    for (const text of [
      "",
      "abc",
      "v2",
      "3 days",
      "2026-01-05",
      "12:30",
      "1,20",
      "1.2.3",
      "-",
      "N/A",
    ]) {
      expect(parseNumber(text), text).toBeNull();
    }
  });
});

describe("sortOrder", () => {
  const sorted = (values: string[], direction: "asc" | "desc") =>
    sortOrder(values, direction).map((i) => values[i]);

  it("sorts a numeric column by value, not by spelling", () => {
    const values = ["10", "9", "1,000", "-2", "3.5"];
    expect(sorted(values, "asc")).toEqual(["-2", "3.5", "9", "10", "1,000"]);
    expect(sorted(values, "desc")).toEqual(["1,000", "10", "9", "3.5", "-2"]);
  });

  it("sorts text ignoring case, with digit runs by value", () => {
    expect(sorted(["v10", "V2", "v1", "beta", "Alpha"], "asc")).toEqual([
      "Alpha",
      "beta",
      "v1",
      "V2",
      "v10",
    ]);
  });

  it("puts ISO dates in date order", () => {
    expect(sorted(["2026-03-01", "2025-12-31", "2026-01-15"], "desc")).toEqual([
      "2026-03-01",
      "2026-01-15",
      "2025-12-31",
    ]);
  });

  it("falls back to text when one filled cell is not a number", () => {
    expect(sorted(["10", "9", "n/a"], "asc")).toEqual(["9", "10", "n/a"]);
  });

  it("puts empty cells last in both directions", () => {
    const values = ["b", "", "a", "  ", "c"];
    expect(sortOrder(values, "asc")).toEqual([2, 0, 4, 1, 3]);
    expect(sortOrder(values, "desc")).toEqual([4, 0, 2, 1, 3]);
    expect(sortOrder(["", "5", "", "1"], "desc")).toEqual([1, 3, 0, 2]);
  });

  it("keeps equal rows in their original order", () => {
    expect(sortOrder(["x", "a", "x", "a", "x"], "asc")).toEqual([
      1, 3, 0, 2, 4,
    ]);
    expect(sortOrder(["x", "a", "x", "a", "x"], "desc")).toEqual([
      0, 2, 4, 1, 3,
    ]);
  });

  it("handles an empty column", () => {
    expect(sortOrder([], "asc")).toEqual([]);
    expect(sortOrder(["", ""], "desc")).toEqual([0, 1]);
  });
});

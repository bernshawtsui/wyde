import { describe, expect, it } from "vitest";
import {
  AUTO_CAP_WIDTH,
  AUTO_FIT_MAX_WIDTH,
  AUTO_MIN_WIDTH,
  SHRINK_FLOOR_WIDTH,
  fitColumnWidths,
  fitSingleColumn,
} from "./columnFit";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("fitColumnWidths", () => {
  it("gives short columns exactly their content width", () => {
    expect(fitColumnWidths([80, 120.2, 200], 2000)).toEqual([80, 121, 200]);
  });

  it("never goes below the minimum, even for empty columns", () => {
    expect(fitColumnWidths([0, 12], 2000)).toEqual([
      AUTO_MIN_WIDTH,
      AUTO_MIN_WIDTH,
    ]);
  });

  it("caps long columns when the table cannot fit anyway", () => {
    expect(fitColumnWidths([90, 5000, 4000], 400)).toEqual([
      90,
      AUTO_CAP_WIDTH,
      AUTO_CAP_WIDTH,
    ]);
  });

  it("squeezes the widest columns when that makes the table fit", () => {
    expect(fitColumnWidths([90, 5000, 4000], 600)).toEqual([90, 255, 255]);
    // The wider column gives way first; a narrower one is left alone.
    expect(fitColumnWidths([90, 5000, 260], 700)).toEqual([90, 350, 260]);
  });

  it("never squeezes below the floor or a column's longest word", () => {
    // The middle column's longest word needs 320; the last is plain prose.
    expect(fitColumnWidths([90, 5000, 4000], 620, [90, 320, 40])).toEqual([
      90, 320, 210,
    ]);
    // 10px less and even the floors (90 + 320 + 200) don't fit: scrolling
    // is unavoidable, so nothing is squeezed.
    expect(fitColumnWidths([90, 5000, 4000], 600, [90, 320, 40])).toEqual([
      90,
      AUTO_CAP_WIDTH,
      AUTO_CAP_WIDTH,
    ]);
    expect(SHRINK_FLOOR_WIDTH).toBe(200);
  });

  it("lets a capped column use spare room, up to its content width", () => {
    // 100 + 380 = 480 used, 1000 available: the long column can have 520
    // more but only needs 120.
    expect(fitColumnWidths([100, 500], 1000)).toEqual([100, 500]);
  });

  it("fills the available width when long columns want more than there is", () => {
    const widths = fitColumnWidths([100, 5000], 1000);
    expect(widths).toEqual([100, 900]);
    expect(sum(widths)).toBeLessThanOrEqual(1000);
  });

  it("satisfies the column that needs least before widening the rest", () => {
    // Spare = 1200 - (100 + 380 + 380) = 340. The 420 column needs only 40;
    // the paragraph column takes what is left.
    expect(fitColumnWidths([100, 420, 9000], 1200)).toEqual([100, 420, 680]);
  });

  it("splits spare room evenly between equally hungry columns", () => {
    const widths = fitColumnWidths([3000, 3000], 1000);
    expect(widths).toEqual([500, 500]);
  });

  it("does not shrink columns when the pane is narrower than the table", () => {
    expect(fitColumnWidths([200, 300, 250], 300)).toEqual([200, 300, 250]);
  });

  it("handles columns with identical overflow without stalling", () => {
    expect(fitColumnWidths([400, 400, 2000], 1400)).toEqual([400, 400, 600]);
  });
});

describe("fitSingleColumn", () => {
  it("rounds up to whole pixels and clamps to the fit range", () => {
    expect(fitSingleColumn(143.2)).toBe(144);
    expect(fitSingleColumn(3)).toBe(AUTO_MIN_WIDTH);
    expect(fitSingleColumn(40000)).toBe(AUTO_FIT_MAX_WIDTH);
  });
});

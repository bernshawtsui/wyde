import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyPosition,
  clampFrac,
  holdPosition,
  readPosition,
} from "./readingPosition";

/**
 * A scrolling `.content` with blocks stacked top to bottom. happy-dom does
 * no layout, so rects are computed here from the given heights, a 20px gap
 * above each block, the current scrollTop and a zoom factor (rects are
 * zoomed, scroll offsets are not — as in the app).
 */
function makeDocument(heights: number[], { zoom = 1, viewHeight = 400 } = {}) {
  const content = document.createElement("div");
  const inner = document.createElement("div");
  content.appendChild(inner);
  const layout = { heights: [...heights], viewHeight };
  const GAP = 20;
  const VIEW_TOP = 50;
  const topOf = (i: number) =>
    layout.heights.slice(0, i).reduce((sum, h) => sum + h + GAP, GAP);
  const rect = (top: number, height: number) =>
    ({ top, height, bottom: top + height }) as DOMRect;
  let scrollTop = 0;
  Object.defineProperty(content, "scrollTop", {
    get: () => scrollTop,
    set: (v: number) => {
      const max = Math.max(0, topOf(layout.heights.length) - layout.viewHeight);
      scrollTop = Math.min(max, Math.max(0, v));
    },
  });
  Object.defineProperty(content, "offsetHeight", {
    get: () => layout.viewHeight,
  });
  content.getBoundingClientRect = () =>
    rect(VIEW_TOP, layout.viewHeight * zoom);
  heights.forEach((_, i) => {
    const block = document.createElement("p");
    block.getBoundingClientRect = () =>
      rect(VIEW_TOP + (topOf(i) - scrollTop) * zoom, layout.heights[i] * zoom);
    inner.appendChild(block);
  });
  return { content, inner, layout, topOf };
}

const TALL = [100, 300, 50, 800, 200, 600];

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("readPosition", () => {
  it("is the very top when nothing is scrolled", () => {
    const { content } = makeDocument(TALL);
    expect(readPosition(content)).toEqual({ block: 0, frac: 0 });
  });

  it("names the block at the top of the view and how far through it", () => {
    const { content, topOf } = makeDocument(TALL);
    content.scrollTop = topOf(1) + 75;
    expect(readPosition(content)).toEqual({ block: 1, frac: 0.25 });
    content.scrollTop = topOf(3);
    expect(readPosition(content)).toEqual({ block: 3, frac: 0 });
  });

  it("records the space above a block as a negative fraction", () => {
    const { content, topOf } = makeDocument(TALL);
    content.scrollTop = topOf(2) - 10; // in the gap between blocks 1 and 2
    expect(readPosition(content)).toEqual({ block: 2, frac: -0.2 });
  });

  it("cannot measure a hidden tab", () => {
    const { content } = makeDocument(TALL, { viewHeight: 0 });
    expect(readPosition(content)).toBeNull();
  });

  it("limits how far above a block a position can be", () => {
    expect(clampFrac(0.4)).toBe(0.4);
    expect(clampFrac(3)).toBe(1);
    expect(clampFrac(-0.5)).toBe(-0.5);
    expect(clampFrac(-1e9)).toBe(-50);
  });
});

describe("applyPosition", () => {
  it("returns to exactly where a position was read", () => {
    const { content, topOf } = makeDocument(TALL);
    for (const top of [1, 15, topOf(1) + 75, topOf(2) - 10, topOf(4) + 133]) {
      content.scrollTop = top;
      const position = readPosition(content)!;
      content.scrollTop = 0;
      expect(applyPosition(content, position)).toBe(true);
      expect(content.scrollTop).toBeCloseTo(top, 0);
    }
  });

  it("keeps the same text at the top after the page reflows", () => {
    const { content, layout, topOf } = makeDocument(TALL);
    content.scrollTop = topOf(3) + 400; // halfway through block 3
    const position = readPosition(content)!;
    // A narrower window: every block is twice as tall.
    layout.heights = layout.heights.map((h) => h * 2);
    applyPosition(content, position);
    expect(content.scrollTop).toBeCloseTo(topOf(3) + 800, 0);
  });

  it("is unaffected by zoom", () => {
    const { content, topOf } = makeDocument(TALL, { zoom: 1.5 });
    content.scrollTop = topOf(1) + 75;
    const position = readPosition(content)!;
    expect(position).toEqual({ block: 1, frac: 0.25 });
    content.scrollTop = 900;
    applyPosition(content, position);
    expect(content.scrollTop).toBeCloseTo(topOf(1) + 75, 0);
  });

  it("goes to the very top for the top position", () => {
    const { content } = makeDocument(TALL);
    content.scrollTop = 700;
    expect(applyPosition(content, { block: 0, frac: 0 })).toBe(true);
    expect(content.scrollTop).toBe(0);
  });

  it("uses the last block when the document got shorter", () => {
    const { content, topOf } = makeDocument([100, 300, 2000]);
    applyPosition(content, { block: 40, frac: 0.5 });
    expect(content.scrollTop).toBeCloseTo(topOf(2) + 1000, 0);
  });

  it("reports when there is nothing to measure yet", () => {
    expect(
      applyPosition(makeDocument(TALL, { viewHeight: 0 }).content, {
        block: 1,
        frac: 0,
      })
    ).toBe(false);
    expect(applyPosition(makeDocument([]).content, { block: 1, frac: 0 })).toBe(
      false
    );
  });
});

describe("holdPosition", () => {
  function stubObserver() {
    const state = {
      notify: () => {},
      disconnected: false,
    };
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          state.notify = callback;
        }
        observe() {}
        unobserve() {}
        disconnect() {
          state.disconnected = true;
        }
      }
    );
    return state;
  }

  it("re-applies the position as late content changes the layout", () => {
    vi.useFakeTimers();
    const observer = stubObserver();
    const { content, layout, topOf } = makeDocument(TALL);
    holdPosition(content, { block: 3, frac: 0.5 });
    expect(content.scrollTop).toBeCloseTo(topOf(3) + 400, 0);
    // An image above finishes loading and pushes everything down.
    layout.heights[1] += 500;
    observer.notify();
    expect(content.scrollTop).toBeCloseTo(topOf(3) + 400, 0);
    expect(topOf(3)).toBe(20 + 100 + 20 + 800 + 20 + 50 + 20);
  });

  it("lets go once the reader does something", () => {
    vi.useFakeTimers();
    const observer = stubObserver();
    const { content, layout } = makeDocument(TALL);
    holdPosition(content, { block: 3, frac: 0.5 });
    const before = content.scrollTop;
    window.dispatchEvent(new Event("wheel"));
    expect(observer.disconnected).toBe(true);
    layout.heights[1] += 500;
    observer.notify();
    expect(content.scrollTop).toBe(before);
  });

  it("lets go by itself after a couple of seconds", () => {
    vi.useFakeTimers();
    const observer = stubObserver();
    const { content } = makeDocument(TALL);
    holdPosition(content, { block: 3, frac: 0.5 });
    vi.advanceTimersByTime(2000);
    expect(observer.disconnected).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(observer.disconnected).toBe(true);
  });

  it("can be released early, more than once", () => {
    vi.useFakeTimers();
    const observer = stubObserver();
    const { content } = makeDocument(TALL);
    const release = holdPosition(content, { block: 1, frac: 0 });
    release();
    release();
    expect(observer.disconnected).toBe(true);
  });
});

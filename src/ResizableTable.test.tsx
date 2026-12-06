import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { ResizableTable } from "./ResizableTable";

let observers: TestResizeObserver[] = [];

class TestResizeObserver implements ResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();

  constructor(readonly callback: ResizeObserverCallback) {
    observers.push(this);
  }
}

beforeEach(() => {
  observers = [];
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function notifyResize() {
  act(() => {
    for (const observer of observers) {
      if (!observer.disconnect.mock.calls.length) {
        observer.callback([], observer);
      }
    }
  });
}

/** happy-dom has no layout engine; supply the browser's measured geometry. */
function mockGeometry(
  container: HTMLElement,
  initialWidths: number[],
  scale = 1
) {
  const wrap = container.querySelector<HTMLDivElement>(
    ".resizable-table-wrap"
  )!;
  const cells = container.querySelectorAll<HTMLTableCellElement>("thead th");
  let widths = initialWidths;
  let left = 30;
  let visible = true;
  const total = () => widths.reduce((sum, width) => sum + width, 0) + 1;
  const setCssWidth = () => {
    wrap.style.width = `${total()}px`;
  };
  setCssWidth();
  Object.defineProperty(wrap, "offsetWidth", {
    configurable: true,
    get: () => (visible ? Math.round(total()) : 0),
  });
  vi.spyOn(wrap, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(left, 0, visible ? total() * scale : 0, 60 * scale)
  );
  cells.forEach((cell, i) => {
    vi.spyOn(cell, "getBoundingClientRect").mockImplementation(() => {
      const offset = widths.slice(0, i).reduce((sum, width) => sum + width, 0);
      return new DOMRect(
        left + (offset + 0.5) * scale,
        0,
        visible ? widths[i] * scale : 0,
        30 * scale
      );
    });
  });
  return {
    setWidths(next: number[]) {
      widths = next;
      setCssWidth();
    },
    setLeft(next: number) {
      left = next;
    },
    setVisible(next: boolean) {
      visible = next;
    },
  };
}

/**
 * Geometry for a table the user hasn't resized: header cells report their
 * natural widths while the table carries the `measuring` class and the
 * requested `<col>` widths otherwise; the outer box reports the pane width
 * while it is being measured. `minContent` is each column's longest word.
 */
function mockAutoGeometry(
  container: HTMLElement,
  natural: number[],
  initialPaneWidth: number,
  minContent: number[] = natural
) {
  const outer = container.querySelector<HTMLDivElement>(".table-outer")!;
  const scroller = container.querySelector<HTMLDivElement>(".table-wrap")!;
  const wrap = container.querySelector<HTMLDivElement>(
    ".resizable-table-wrap"
  )!;
  const table = container.querySelector("table")!;
  const cells = container.querySelectorAll<HTMLTableCellElement>("thead th");
  let paneWidth = initialPaneWidth;
  const widths = () =>
    table.classList.contains("measuring")
      ? natural
      : table.classList.contains("measuring-min")
        ? minContent
        : Array.from(
            table.querySelectorAll<HTMLElement>("colgroup col"),
            (col) => parseFloat(col.style.width)
          );
  const total = () => widths().reduce((sum, width) => sum + width, 0);
  Object.defineProperty(wrap, "offsetWidth", {
    configurable: true,
    get: total,
  });
  vi.spyOn(wrap, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, 0, total(), 60)
  );
  cells.forEach((cell, i) => {
    vi.spyOn(cell, "getBoundingClientRect").mockImplementation(() => {
      const current = widths();
      const offset = current.slice(0, i).reduce((sum, w) => sum + w, 0);
      return new DOMRect(offset, 0, current[i], 30);
    });
  });
  const visibleWidth = () =>
    outer.classList.contains("measuring")
      ? paneWidth
      : Math.min(paneWidth, total());
  for (const box of [outer, scroller]) {
    vi.spyOn(box, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, 0, visibleWidth(), 60)
    );
  }
  Object.defineProperty(scroller, "clientWidth", {
    configurable: true,
    get: visibleWidth,
  });
  Object.defineProperty(scroller, "scrollWidth", {
    configurable: true,
    get: () => Math.max(visibleWidth(), total()),
  });
  return {
    setPaneWidth(next: number) {
      paneWidth = next;
    },
  };
}

function colWidths(container: HTMLElement) {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      ".resizable-table-wrap colgroup col"
    ),
    (col) => parseFloat(col.style.width)
  );
}

function handleOffsets(container: HTMLElement) {
  return Array.from(
    container.querySelectorAll<HTMLElement>(".resize-handle"),
    (handle) => parseFloat(handle.style.left)
  );
}

/**
 * Render a ResizableTable with `numCols` columns. The thead/tbody are
 * passed as *separate* JSX children (not wrapped in a fragment) so
 * `Children.toArray` sees them flat — matches what react-markdown does
 * in production.
 */
function renderTable(
  numCols: number,
  widths?: number[],
  onWidthsChange: (w: number[]) => void = () => {},
  override?: ReactNode
) {
  return render(
    <ResizableTable widths={widths} onWidthsChange={onWidthsChange}>
      <thead>
        <tr>
          {Array.from({ length: numCols }, (_, i) => (
            <th key={i}>col{i}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        <tr>
          {Array.from({ length: numCols }, (_, i) => (
            <td key={i}>v{i}</td>
          ))}
        </tr>
      </tbody>
      {override}
    </ResizableTable>
  );
}

describe("ResizableTable", () => {
  it("renders a colgroup with the supplied widths", () => {
    const { container } = renderTable(3, [100, 150, 200]);
    const cols = container.querySelectorAll("colgroup col");
    expect(cols).toHaveLength(3);
    expect((cols[0] as HTMLElement).style.width).toBe("100px");
    expect((cols[1] as HTMLElement).style.width).toBe("150px");
    expect((cols[2] as HTMLElement).style.width).toBe("200px");
    expect(container.querySelector("table")).toHaveStyle({ width: "450px" });
  });

  it("uses default widths when widths prop is undefined", () => {
    const { container } = renderTable(3);
    const cols = container.querySelectorAll("colgroup col");
    expect(cols).toHaveLength(3);
    cols.forEach((c) => expect((c as HTMLElement).style.width).toBe("200px"));
  });

  it("falls back to defaults when widths.length doesn't match column count", () => {
    const { container } = renderTable(3, [1, 2]);
    const cols = container.querySelectorAll("colgroup col");
    cols.forEach((c) => expect((c as HTMLElement).style.width).toBe("200px"));
  });

  it("renders one resize handle per column", () => {
    const { container } = renderTable(3, [100, 150, 200]);
    expect(container.querySelectorAll(".resize-handle")).toHaveLength(3);
  });

  it("positions handles at rendered cell edges, including collapsed borders", () => {
    const onWidthsChange = vi.fn();
    const { container } = renderTable(3, [100, 100, 100], onWidthsChange);
    mockGeometry(container, [140, 180, 220]);
    notifyResize();
    expect(handleOffsets(container)).toEqual([140.5, 320.5, 540.5]);
    expect(onWidthsChange).not.toHaveBeenCalled();
  });

  it("uses fractional CSS widths rather than rounded offsetWidth under zoom", () => {
    const { container } = renderTable(2, [100, 100]);
    mockGeometry(container, [100.25, 120.25], 1.3);
    notifyResize();
    const offsets = handleOffsets(container);
    expect(offsets[0]).toBeCloseTo(100.75);
    expect(offsets[1]).toBeCloseTo(221);
  });

  it("tracks column redistribution even when the table's total width is unchanged", () => {
    const { container } = renderTable(2, [100, 200]);
    const geometry = mockGeometry(container, [100, 200]);
    notifyResize();
    const cells = container.querySelectorAll("thead th");
    expect(observers[0].observe).toHaveBeenCalledWith(cells[0]);
    expect(observers[0].observe).toHaveBeenCalledWith(cells[1]);
    geometry.setWidths([140, 160]);
    notifyResize();
    expect(handleOffsets(container)).toEqual([140.5, 300.5]);
  });

  it("remeasures on window resize without committing column widths", () => {
    const onWidthsChange = vi.fn();
    const { container } = renderTable(2, [100, 200], onWidthsChange);
    mockGeometry(container, [120, 180]);
    fireEvent(window, new Event("resize"));
    expect(handleOffsets(container)).toEqual([120.5, 300.5]);
    expect(onWidthsChange).not.toHaveBeenCalled();
  });

  it("keeps local offsets aligned after horizontal scrolling", () => {
    const { container } = renderTable(2, [100, 200]);
    const geometry = mockGeometry(container, [100, 200], 1.6);
    notifyResize();
    geometry.setLeft(-120);
    notifyResize();
    const offsets = handleOffsets(container);
    expect(offsets[0]).toBeCloseTo(100.5);
    expect(offsets[1]).toBeCloseTo(300.5);
  });

  it("does not measure hidden tables as zero-width columns and updates when shown", () => {
    const { container } = renderTable(2, [100, 200]);
    const geometry = mockGeometry(container, [100, 200]);
    notifyResize();
    geometry.setVisible(false);
    geometry.setWidths([180, 120]);
    notifyResize();
    expect(handleOffsets(container)).toEqual([100.5, 300.5]);
    geometry.setVisible(true);
    notifyResize();
    expect(handleOffsets(container)).toEqual([180.5, 300.5]);
  });

  it("releases the geometry observer on unmount", () => {
    const { unmount } = renderTable(2);
    const observer = observers[0];
    unmount();
    expect(observer.disconnect).toHaveBeenCalledOnce();
  });

  it("renders no colgroup when there are no columns", () => {
    const { container } = render(
      <ResizableTable onWidthsChange={() => {}}>
        <tbody>
          <tr>
            <td>orphan</td>
          </tr>
        </tbody>
      </ResizableTable>
    );
    expect(container.querySelector("colgroup")).toBeNull();
  });

  it("commits final widths once on mouseup, not on every mousemove", () => {
    const onWidthsChange = vi.fn();
    const { container } = renderTable(2, [100, 100], onWidthsChange);
    const handle = container.querySelectorAll(".resize-handle")[0]!;
    fireEvent.mouseDown(handle, { clientX: 100 });
    fireEvent.mouseMove(window, { clientX: 130 });
    fireEvent.mouseMove(window, { clientX: 160 });
    expect(onWidthsChange).not.toHaveBeenCalled(); // commit-on-drop
    fireEvent.mouseUp(window);
    expect(onWidthsChange).toHaveBeenCalledTimes(1);
    const final = onWidthsChange.mock.calls[0][0];
    expect(final[0]).toBe(160); // 100 + (160 - 100)
    expect(final[1]).toBe(100); // unchanged
  });

  it("starts a drag from rendered widths rather than jumping to requested widths", () => {
    const onWidthsChange = vi.fn();
    const { container } = renderTable(2, [100, 100], onWidthsChange);
    mockGeometry(container, [150, 180]);
    const handle = container.querySelector(".resize-handle")!;
    fireEvent.mouseDown(handle, { clientX: 180.5 });
    fireEvent.mouseMove(window, { clientX: 240.5 });
    fireEvent.mouseUp(window);
    expect(onWidthsChange).toHaveBeenCalledWith([210, 180]);
  });

  it.each([0.5, 1.3, 1.6, 3])(
    "converts drag movement to local pixels at zoom %s",
    (scale) => {
      const onWidthsChange = vi.fn();
      const { container } = renderTable(2, [100, 200], onWidthsChange);
      mockGeometry(container, [100, 200], scale);
      const handle = container.querySelector(".resize-handle")!;
      fireEvent.mouseDown(handle, { clientX: 30 + 100.5 * scale });
      fireEvent.mouseMove(window, { clientX: 30 + 160.5 * scale });
      fireEvent.mouseUp(window);
      expect(onWidthsChange).toHaveBeenCalledOnce();
      const final = onWidthsChange.mock.calls[0][0];
      expect(final[0]).toBeCloseTo(160);
      expect(final[1]).toBeCloseTo(200);
    }
  );

  it("clamps the dragged column to MIN_WIDTH (40px)", () => {
    const onWidthsChange = vi.fn();
    const { container } = renderTable(2, [100, 100], onWidthsChange);
    const handle = container.querySelectorAll(".resize-handle")[0]!;
    fireEvent.mouseDown(handle, { clientX: 100 });
    fireEvent.mouseMove(window, { clientX: -500 });
    fireEvent.mouseUp(window);
    expect(onWidthsChange.mock.calls[0][0][0]).toBe(40);
  });

  it("removes the body.resizing class on mouseup", () => {
    const { container } = renderTable(1, [100]);
    const handle = container.querySelector(".resize-handle")!;
    fireEvent.mouseDown(handle, { clientX: 100 });
    expect(document.body.classList.contains("resizing")).toBe(true);
    fireEvent.mouseUp(window);
    expect(document.body.classList.contains("resizing")).toBe(false);
  });
});

describe("ResizableTable auto-fit", () => {
  it("sizes untouched columns to their content once it can measure them", () => {
    const onWidthsChange = vi.fn();
    const { container } = renderTable(3, undefined, onWidthsChange);
    mockAutoGeometry(container, [60, 150, 2000], 800);
    notifyResize();
    // The two short columns get their content width; the long one takes
    // the rest of the 800px pane.
    expect(colWidths(container)).toEqual([61, 151, 588]);
    expect(container.querySelector("table")).toHaveStyle({ width: "800px" });
    // Auto-fit is display-only: nothing is reported as a user choice.
    expect(onWidthsChange).not.toHaveBeenCalled();
  });

  it("keeps a narrow table compact instead of stretching it", () => {
    const { container } = renderTable(2);
    mockAutoGeometry(container, [70, 90], 1200);
    notifyResize();
    expect(colWidths(container)).toEqual([71, 91]);
  });

  it("re-fits to the pane when it is resized, without re-measuring content", () => {
    const { container } = renderTable(3);
    const geometry = mockAutoGeometry(container, [60, 150, 2000], 800);
    notifyResize();
    geometry.setPaneWidth(1300);
    notifyResize();
    expect(colWidths(container)).toEqual([61, 151, 1088]);
    geometry.setPaneWidth(400);
    notifyResize();
    expect(colWidths(container)).toEqual([61, 151, 380]);
  });

  it("leaves widths the user chose alone", () => {
    const { container } = renderTable(3, [100, 100, 100]);
    mockAutoGeometry(container, [60, 150, 2000], 800);
    notifyResize();
    expect(colWidths(container)).toEqual([100, 100, 100]);
  });

  it("restores the scroll position it disturbed while measuring", () => {
    const { container } = renderTable(3);
    const scroller = container.querySelector<HTMLDivElement>(".table-wrap")!;
    mockAutoGeometry(container, [60, 150, 2000], 800);
    scroller.scrollLeft = 240;
    notifyResize();
    expect(scroller.scrollLeft).toBe(240);
    expect(container.querySelector(".measuring, .measuring-min")).toBeNull();
  });

  it("squeezes wrapping columns so a slightly-too-wide table needs no scrolling", () => {
    const { container } = renderTable(3);
    // Capped: 100 + 380 + 380 = 860 in a 700px pane. Both long columns are
    // prose (longest word 90px), so they can give up 80px each.
    mockAutoGeometry(container, [99, 3000, 3000], 700, [99, 90, 90]);
    notifyResize();
    expect(colWidths(container)).toEqual([100, 300, 300]);
  });

  it("will not squeeze a column below its longest unbreakable word", () => {
    const { container } = renderTable(3);
    mockAutoGeometry(container, [99, 3000, 3000], 700, [99, 340, 90]);
    notifyResize();
    expect(colWidths(container)).toEqual([100, 341, 259]);
  });

  it("fits one column to its content on divider double-click", () => {
    const onWidthsChange = vi.fn();
    const { container } = renderTable(2, [100, 100], onWidthsChange);
    mockAutoGeometry(container, [60, 150], 800);
    fireEvent.doubleClick(container.querySelectorAll(".resize-handle")[1]!);
    expect(onWidthsChange).toHaveBeenCalledExactlyOnceWith([100, 151]);
  });

  it("freezes a narrow first column only while the table overflows its view", () => {
    const { container } = renderTable(4);
    const geometry = mockAutoGeometry(container, [79, 900, 900, 900], 700);
    notifyResize();
    const table = container.querySelector("table")!;
    // 80 + 3 * 380 is wider than the 700px view.
    expect(table.classList.contains("freeze-first")).toBe(true);
    geometry.setPaneWidth(4000);
    notifyResize();
    expect(table.classList.contains("freeze-first")).toBe(false);
  });

  it("does not freeze a first column that would crowd out the rest", () => {
    const { container } = renderTable(3, [400, 500, 500]);
    mockAutoGeometry(container, [400, 500, 500], 700);
    notifyResize();
    expect(
      container.querySelector("table")!.classList.contains("freeze-first")
    ).toBe(false);
  });
});

describe("ResizableTable floating scrollbar", () => {
  it("is only present while the table is wider than its view", () => {
    const { container } = renderTable(3, [100, 150, 200]);
    const geometry = mockAutoGeometry(container, [100, 150, 200], 300);
    notifyResize();
    expect(container.querySelector(".table-hscroll")).not.toBeNull();
    geometry.setPaneWidth(900);
    notifyResize();
    expect(container.querySelector(".table-hscroll")).toBeNull();
  });
});

describe("ResizableTable pinned header", () => {
  type Entry = Pick<
    IntersectionObserverEntry,
    "target" | "isIntersecting" | "boundingClientRect" | "rootBounds"
  >;
  let notify: (entries: Entry[]) => void = () => {};

  beforeEach(() => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: (entries: Entry[]) => void) {
          notify = callback;
        }
        observe() {}
        disconnect() {}
      }
    );
  });

  function report(container: HTMLElement, topY: number, bottomY: number) {
    const root = new DOMRect(0, 100, 800, 600);
    const entry = (selector: string, y: number): Entry => ({
      target: container.querySelector(selector)!,
      isIntersecting: y >= root.top && y <= root.bottom,
      boundingClientRect: new DOMRect(0, y, 1, 1),
      rootBounds: root,
    });
    act(() =>
      notify([
        entry(".table-sentinel-top", topY),
        entry(".table-sentinel-bottom", bottomY),
      ])
    );
  }

  it("shows no header copy while the real header is on screen", () => {
    const { container } = renderTable(3, [100, 150, 200]);
    report(container, 300, 2000);
    expect(container.querySelector(".table-head-pin")).toBeNull();
    expect(container.querySelectorAll("thead")).toHaveLength(1);
  });

  it("pins a copy with matching column widths once the header scrolls off the top", () => {
    const { container } = renderTable(3, [100, 150, 200]);
    report(container, -400, 900);
    const pin = container.querySelector(".table-head-pin")!;
    expect(pin).toHaveAttribute("aria-hidden");
    expect(pin.querySelectorAll("th")).toHaveLength(3);
    expect(
      Array.from(
        pin.querySelectorAll<HTMLElement>("col"),
        (col) => col.style.width
      )
    ).toEqual(["100px", "150px", "200px"]);
    expect(pin.querySelector("tbody")).toBeNull();
  });

  it("drops the copy when the table has scrolled past, or back into view", () => {
    const { container } = renderTable(3, [100, 150, 200]);
    report(container, -400, 900);
    expect(container.querySelector(".table-head-pin")).not.toBeNull();
    report(container, -2000, -50);
    expect(container.querySelector(".table-head-pin")).toBeNull();
    report(container, -400, 900);
    report(container, 120, 1500);
    expect(container.querySelector(".table-head-pin")).toBeNull();
  });

  it("moves the header copy and floating scrollbar with the table body", () => {
    const { container } = renderTable(3, [100, 150, 200]);
    // 450px of table in a 300px view: the floating scrollbar appears.
    mockAutoGeometry(container, [100, 150, 200], 300);
    notifyResize();
    report(container, -400, 900);
    const body = container.querySelector<HTMLElement>(".table-wrap")!;
    const bar = container.querySelector<HTMLElement>(".table-hscroll")!;
    const clip = container.querySelector<HTMLElement>(".table-head-clip")!;
    body.scrollLeft = 120;
    fireEvent.scroll(body);
    expect(bar.scrollLeft).toBe(120);
    expect(clip.scrollLeft).toBe(120);
    bar.scrollLeft = 40;
    fireEvent.scroll(bar);
    expect(body.scrollLeft).toBe(40);
    expect(clip.scrollLeft).toBe(40);
  });
});

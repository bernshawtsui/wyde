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

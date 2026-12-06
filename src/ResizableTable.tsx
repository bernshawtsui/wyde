import {
  Children,
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  ReactElement,
  ReactNode,
} from "react";
import { RowPanel } from "./RowPanel";
import { fitColumnWidths, fitSingleColumn } from "./lib/columnFit";
import { syncPaneWidth } from "./lib/paneWidth";
import { sortOrder, type SortDirection } from "./lib/tableSort";

/** Used only when the browser can't measure the table (e.g. it's hidden). */
const DEFAULT_WIDTH = 200;
const MIN_WIDTH = 40;
/** Freeze the first column only if it leaves most of the view for the rest. */
const FREEZE_MAX_SHARE = 0.4;

function findHead(children: ReactNode): ReactNode {
  for (const child of Children.toArray(children)) {
    if (isValidElement(child) && child.type === "thead") return child;
  }
  return null;
}

function countColumns(children: ReactNode): number {
  const head = findHead(children);
  if (!isValidElement<{ children?: ReactNode }>(head)) return 0;
  for (const row of Children.toArray(head.props.children)) {
    if (!isValidElement<{ children?: ReactNode }>(row)) continue;
    return Children.toArray(row.props.children).filter(isValidElement).length;
  }
  return 0;
}

type Parent = ReactElement<{ children?: ReactNode; className?: string }>;

function isParent(node: ReactNode): node is Parent {
  return isValidElement(node);
}

function elementsIn(node: ReactNode): Parent[] {
  return Children.toArray(node).filter(isParent);
}

/** The text a reader sees in a rendered cell, for sorting. */
function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isParent(node)) {
    return node.type === "br" ? " " : textOf(node.props.children);
  }
  return "";
}

interface Sort {
  col: number;
  direction: SortDirection;
}

interface TableParts {
  /** The table's children, with the header made clickable and rows sorted. */
  content: ReactNode[];
  /** The (clickable) header on its own, for the pinned copy. */
  head: ReactNode;
  /** Header and cell contents in display order, for the row view. */
  headers: ReactNode[];
  rows: ReactNode[][];
}

/**
 * Rebuild a table's children with a sortable header and, when a sort is
 * active, its body rows reordered. Rows keep their keys, so React moves the
 * existing DOM rows rather than recreating them (an open cell editor
 * survives a sort).
 */
function arrangeTable(
  children: ReactNode,
  sort: Sort | null,
  onSort: (col: number) => void
): TableParts {
  const parts = Children.toArray(children);
  let head: ReactNode = null;
  let headers: ReactNode[] = [];
  const rows: ReactNode[][] = [];

  const content = parts.map((part) => {
    if (!isParent(part)) return part;
    if (part.type === "thead" && head === null) {
      const headRows = elementsIn(part.props.children);
      const decorated = headRows.map((row, r) => {
        if (r > 0) return row;
        const cells = elementsIn(row.props.children);
        headers = cells.map((cell) => cell.props.children);
        return cloneElement(
          row,
          undefined,
          cells.map((cell, col) =>
            cloneElement(cell as ReactElement<Record<string, unknown>>, {
              className: [cell.props.className, "sortable"]
                .filter(Boolean)
                .join(" "),
              "aria-sort":
                sort?.col !== col
                  ? "none"
                  : sort.direction === "asc"
                    ? "ascending"
                    : "descending",
              title: "Click to sort",
              onClick: () => onSort(col),
            })
          )
        );
      });
      head = cloneElement(part, undefined, decorated);
      return head;
    }
    if (part.type === "tbody") {
      const bodyRows = elementsIn(part.props.children);
      const cells = bodyRows.map((row) => elementsIn(row.props.children));
      const order = sort
        ? sortOrder(
            cells.map((row) => textOf(row[sort.col]?.props.children)),
            sort.direction
          )
        : bodyRows.map((_, i) => i);
      for (const i of order) rows.push(cells[i].map((c) => c.props.children));
      return cloneElement(
        part,
        undefined,
        order.map((i) => bodyRows[i])
      );
    }
    return part;
  });
  return { content, head, headers, rows };
}

function defaultWidths(numCols: number): number[] {
  return Array(numCols).fill(DEFAULT_WIDTH);
}

function headerCells(table: HTMLTableElement | null): HTMLTableCellElement[] {
  return Array.from(
    table?.querySelectorAll<HTMLTableCellElement>(
      ":scope > thead > tr:first-child > th, :scope > thead > tr:first-child > td"
    ) ?? []
  );
}

function readColumnGeometry(
  table: HTMLTableElement | null,
  wrap: HTMLDivElement | null
): { widths: number[]; offsets: number[]; scale: number } | null {
  const headers = headerCells(table);
  if (!headers.length || !wrap) return null;
  const wrapRect = wrap.getBoundingClientRect();
  const cssWidth = parseFloat(getComputedStyle(wrap).width) || wrap.offsetWidth;
  if (wrapRect.width <= 0 || cssWidth <= 0) return null;

  // Rects and pointer coordinates include CSS zoom; handle offsets do not.
  const scale = wrapRect.width / cssWidth;
  const origin = wrapRect.left + wrap.clientLeft * scale;
  const cells = headers.map((cell) => cell.getBoundingClientRect());
  if (cells.some((cell) => cell.width <= 0)) return null;
  return {
    widths: cells.map((cell) => cell.width / scale),
    offsets: cells.map((cell) => (cell.right - origin) / scale),
    scale,
  };
}

/**
 * Run `read` with `className` temporarily applied to `el`. The class changes
 * layout, which can clamp the table's horizontal scroll position, so that is
 * restored. Everything happens synchronously — nothing is painted in between.
 */
function withClass<T>(
  el: HTMLElement,
  className: string,
  scroller: HTMLElement | null,
  read: () => T
): T {
  const left = scroller?.scrollLeft ?? 0;
  el.classList.add(className);
  try {
    return read();
  } finally {
    el.classList.remove(className);
    if (scroller && scroller.scrollLeft !== left) scroller.scrollLeft = left;
  }
}

interface ContentWidths {
  /** Per column: width if nothing wrapped. */
  natural: number[];
  /** Per column: width of the longest unbreakable word. */
  min: number[];
}

/**
 * Measure what each column's content wants, in local CSS px. The
 * `measuring` / `measuring-min` classes (styles.css) switch the table to
 * auto layout — unwrapped, then wrapped as tightly as possible — for the
 * duration of each read.
 */
function measureContentWidths(
  table: HTMLTableElement | null,
  wrap: HTMLDivElement | null,
  scroller: HTMLDivElement | null
): ContentWidths | null {
  if (!table || !wrap) return null;
  // +1 absorbs sub-pixel rounding that would otherwise wrap the last word.
  const read = () =>
    readColumnGeometry(table, wrap)?.widths.map((w) => w + 1) ?? null;
  const natural = withClass(table, "measuring", scroller, read);
  if (!natural) return null;
  const min = withClass(table, "measuring-min", scroller, read);
  return { natural, min: min?.length === natural.length ? min : [] };
}

/** Widest the table can be before it has to scroll, in local CSS px. */
function measureAvailableWidth(
  outer: HTMLDivElement | null,
  wrap: HTMLDivElement | null,
  scroller: HTMLDivElement | null
): number | null {
  if (!outer || !wrap) return null;
  // Tables are measured before the tab's own effects run on first render,
  // so make sure the width they're laid out against is current.
  syncPaneWidth(outer.closest<HTMLElement>(".content"));
  const wrapRect = wrap.getBoundingClientRect();
  const cssWidth = parseFloat(getComputedStyle(wrap).width) || wrap.offsetWidth;
  if (wrapRect.width <= 0 || cssWidth <= 0) return null;
  const scale = wrapRect.width / cssWidth;
  // `.table-outer.measuring` stretches the box to its maximum width.
  const max = withClass(
    outer,
    "measuring",
    scroller,
    () => outer.getBoundingClientRect().width
  );
  return max > 0 ? max / scale : null;
}

function sameWidths(a: number[] | null, b: number[]): boolean {
  return a?.length === b.length && a.every((w, i) => w === b[i]);
}

interface ResizableTableProps {
  children: ReactNode;
  /** Widths the user chose by dragging. When undefined, columns auto-fit. */
  widths?: number[];
  onWidthsChange: (widths: number[]) => void;
  /** Go back to content-sized columns. Offered only when `widths` is set. */
  onWidthsReset?: () => void;
  /** Show each row on a single line, clipping long cells. */
  nowrap?: boolean;
  onNowrapChange?: (nowrap: boolean) => void;
}

/**
 * Controlled `<table>` wrapper with draggable column dividers.
 *
 * Until the user drags a divider, columns are sized to their content (see
 * `fitColumnWidths`). Double-clicking a divider fits that one column.
 *
 * The table scrolls sideways in its own box but vertically with the page.
 * While its real header is scrolled off the top, a copy is pinned to the top
 * of the pane; a slim scrollbar likewise rides the bottom of the pane, so
 * both stay in reach however long the table is. For tables wider than their
 * view, a narrow first column is frozen in place.
 *
 * Clicking a column header sorts the rows by it (again to reverse, a third
 * time to restore the file's order). Sorting only changes what is shown.
 * Hovering a row offers a button, in the margin beside it, that opens the
 * row as a vertical list of fields (see `RowPanel`).
 *
 * Width state lives in the parent (per-tab), so column widths persist
 * across file/tab switches. The component still tracks live drag state
 * internally for smooth real-time updates, but every change is reported
 * up via `onWidthsChange`.
 */
export function ResizableTable({
  children,
  widths,
  onWidthsChange,
  onWidthsReset,
  nowrap = false,
  onNowrapChange,
}: ResizableTableProps) {
  const numCols = useMemo(() => countColumns(children), [children]);
  const [sort, setSort] = useState<Sort | null>(null);
  const onSort = useCallback((col: number) => {
    // A click that ends a text selection or a column drag isn't a sort.
    if (!window.getSelection()?.isCollapsed) return;
    if (document.body.classList.contains("resizing")) return;
    setSort((prev) =>
      prev?.col !== col
        ? { col, direction: "asc" }
        : prev.direction === "asc"
          ? { col, direction: "desc" }
          : null
    );
  }, []);
  // A sort on a column that no longer exists means nothing.
  const activeSort = sort && sort.col < numCols ? sort : null;
  const { content, head, headers, rows } = useMemo(
    () => arrangeTable(children, activeSort, onSort),
    [children, activeSort, onSort]
  );
  // Row view: which displayed row is open, and which one the pointer is on.
  const [openRow, setOpenRow] = useState<number | null>(null);
  const [hoverRow, setHoverRow] = useState<{
    index: number;
    top: number;
    height: number;
  } | null>(null);
  const [panelHost, setPanelHost] = useState<Element | null>(null);
  const hasExplicit = widths != null && widths.length === numCols;
  const fallbackWidths = useMemo(() => defaultWidths(numCols), [numCols]);
  const [autoWidths, setAutoWidths] = useState<number[] | null>(null);
  const propsWidths = hasExplicit
    ? widths
    : autoWidths?.length === numCols
      ? autoWidths
      : fallbackWidths;

  // Live widths during a drag — local state so 60fps drag updates only
  // re-render this component, not the entire ReactMarkdown tree above it.
  // On mouseup we push the final value up via `onWidthsChange` (one parent
  // re-render per drag instead of one per mousemove).
  const [dragWidths, setDragWidths] = useState<number[] | null>(null);
  const effectiveWidths = dragWidths ?? propsWidths;
  const outerRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const pinClipRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const topSentinelRef = useRef<HTMLDivElement>(null);
  const bottomSentinelRef = useRef<HTMLDivElement>(null);
  const [measuredOffsets, setMeasuredOffsets] = useState<number[] | null>(null);
  const [overflowing, setOverflowing] = useState(false);
  const [freezeFirst, setFreezeFirst] = useState(false);
  const [pinned, setPinned] = useState(false);
  // Content widths are cached so a pane resize only has to re-read the
  // available width, not re-lay-out the whole table twice.
  const contentRef = useRef<ContentWidths | null>(null);

  const measureColumns = useCallback(() => {
    const geometry = readColumnGeometry(tableRef.current, wrapRef.current);
    if (!geometry || geometry.offsets.length !== numCols) return;
    setMeasuredOffsets((prev) =>
      prev?.length === numCols &&
      prev.every((offset, i) => offset === geometry.offsets[i])
        ? prev
        : geometry.offsets
    );
    const scroller = scrollerRef.current;
    if (scroller) {
      const visible = scroller.getBoundingClientRect().width / geometry.scale;
      const total = geometry.widths.reduce((sum, w) => sum + w, 0);
      const over = visible > 0 && total > visible + 1;
      setOverflowing(over);
      setFreezeFirst(
        over && numCols > 2 && geometry.widths[0] <= visible * FREEZE_MAX_SHARE
      );
    }
  }, [numCols]);

  const refit = useCallback(
    (remeasure: boolean) => {
      const table = tableRef.current;
      const wrap = wrapRef.current;
      const scroller = scrollerRef.current;
      if (remeasure || contentRef.current?.natural.length !== numCols) {
        contentRef.current = measureContentWidths(table, wrap, scroller);
      }
      const content = contentRef.current;
      if (content?.natural.length !== numCols) return;
      const available = measureAvailableWidth(outerRef.current, wrap, scroller);
      if (available == null) return;
      const next = fitColumnWidths(content.natural, available, content.min);
      setAutoWidths((prev) => (sameWidths(prev, next) ? prev : next));
    },
    [numCols]
  );

  // Content changed (or the user's widths were dropped): size to content
  // again, before paint so the table never flashes at the wrong widths.
  useLayoutEffect(() => {
    if (hasExplicit) {
      contentRef.current = null;
      return;
    }
    refit(true);
  }, [children, hasExplicit, refit]);

  useLayoutEffect(() => {
    measureColumns();
  });

  useEffect(() => {
    const table = tableRef.current;
    const wrap = wrapRef.current;
    if (!table || !wrap) return;
    const onResize = () => {
      // The pane changed size, or a hidden tab just became visible.
      if (!hasExplicit) refit(false);
      measureColumns();
    };
    const observer = new ResizeObserver(onResize);
    observer.observe(wrap);
    observer.observe(table);
    if (outerRef.current) observer.observe(outerRef.current);
    for (const cell of headerCells(table)) {
      observer.observe(cell);
    }
    window.addEventListener("resize", onResize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [children, hasExplicit, measureColumns, refit]);

  // Pin a copy of the header while the real one is scrolled off the top of
  // the pane and there is still table left underneath it. Position is plain
  // CSS (`position: sticky`); this only decides whether the copy is shown.
  useEffect(() => {
    const outer = outerRef.current;
    const top = topSentinelRef.current;
    const bottom = bottomSentinelRef.current;
    if (!outer || !top || !bottom) return;
    if (typeof IntersectionObserver === "undefined") return;
    let topAbove = false;
    let bottomAbove = false;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const above =
            !entry.isIntersecting &&
            entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0);
          if (entry.target === top) topAbove = above;
          else bottomAbove = above;
        }
        setPinned(topAbove && !bottomAbove);
      },
      { root: outer.closest(".content") }
    );
    observer.observe(top);
    observer.observe(bottom);
    return () => observer.disconnect();
  }, [numCols]);

  // The table body, the pinned header copy and the floating scrollbar are
  // three scroll boxes that must move as one.
  const syncScroll = useCallback((from: "body" | "bar") => {
    const scroller = scrollerRef.current;
    const bar = barRef.current;
    if (!scroller) return;
    const left = from === "bar" && bar ? bar.scrollLeft : scroller.scrollLeft;
    for (const el of [scroller, bar, pinClipRef.current]) {
      if (el && Math.abs(el.scrollLeft - left) > 0.5) el.scrollLeft = left;
    }
  }, []);

  // The copy and the scrollbar mount on demand; start them where the body is.
  useLayoutEffect(() => {
    if (pinned || overflowing) syncScroll("body");
  }, [pinned, overflowing, syncScroll]);

  // Refs so the (run-once) listener effect can read the latest values
  // without re-binding on every prop change.
  const dragWidthsRef = useRef<number[] | null>(null);
  const onWidthsChangeRef = useRef(onWidthsChange);
  onWidthsChangeRef.current = onWidthsChange;

  const dragState = useRef<{
    col: number;
    startX: number;
    startWidth: number;
    startWidths: number[];
    scale: number;
  } | null>(null);

  useEffect(() => {
    function onMove(e: MouseEvent) {
      const s = dragState.current;
      if (!s) return;
      const next = Math.max(
        MIN_WIDTH,
        s.startWidth + (e.clientX - s.startX) / s.scale
      );
      const base = dragWidthsRef.current ?? s.startWidths;
      if (base[s.col] === next) return;
      const updated = base.slice();
      updated[s.col] = next;
      dragWidthsRef.current = updated;
      setDragWidths(updated);
    }
    function onUp() {
      if (!dragState.current) return;
      dragState.current = null;
      document.body.classList.remove("resizing");
      // Commit the final widths to the parent exactly once, then clear
      // the local drag state. React batches these two state updates, so
      // there's no flicker between "drag widths" and "props widths".
      const final = dragWidthsRef.current;
      if (final) {
        onWidthsChangeRef.current(final);
        dragWidthsRef.current = null;
        setDragWidths(null);
      }
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      // Defensive: never leave the cursor stuck on `col-resize` if the
      // component unmounts mid-drag.
      document.body.classList.remove("resizing");
    };
  }, []);

  function startDrag(col: number, e: ReactMouseEvent) {
    e.preventDefault();
    const geometry = readColumnGeometry(tableRef.current, wrapRef.current);
    const startWidths =
      geometry?.widths.length === numCols ? geometry.widths : effectiveWidths;
    dragState.current = {
      col,
      startX: e.clientX,
      startWidth: startWidths[col] ?? DEFAULT_WIDTH,
      startWidths,
      scale: geometry?.scale ?? 1,
    };
    document.body.classList.add("resizing");
  }

  /** Double-click a divider: make that column exactly as wide as its content. */
  function fitColumn(col: number) {
    const table = tableRef.current;
    const wrap = wrapRef.current;
    const content = measureContentWidths(table, wrap, scrollerRef.current);
    if (content?.natural.length !== numCols) return;
    const geometry = readColumnGeometry(table, wrap);
    const base =
      geometry?.widths.length === numCols ? geometry.widths : effectiveWidths;
    const next = base.slice();
    next[col] = fitSingleColumn(content.natural[col]);
    if (next[col] !== base[col]) onWidthsChange(next);
  }

  const offsets = useMemo(() => {
    const out: number[] = [];
    let cum = 0;
    for (const w of effectiveWidths) {
      cum += w;
      out.push(cum);
    }
    return out;
  }, [effectiveWidths]);
  const handleOffsets =
    measuredOffsets?.length === numCols ? measuredOffsets : offsets;

  function trackRow(e: ReactMouseEvent) {
    const outer = outerRef.current;
    const row = (e.target as Element).closest?.("tbody > tr");
    if (!outer || !row || row.closest("table") !== tableRef.current) return;
    const index = Array.prototype.indexOf.call(
      row.parentElement?.children ?? [],
      row
    );
    if (index < 0 || index === hoverRow?.index) return;
    const box = outer.getBoundingClientRect();
    const rect = row.getBoundingClientRect();
    const scale = outer.offsetWidth > 0 ? box.width / outer.offsetWidth : 1;
    setHoverRow({
      index,
      top: (rect.top - box.top) / scale,
      height: rect.height / scale,
    });
  }

  function showRow(index: number) {
    setPanelHost(outerRef.current?.closest(".pane-body") ?? document.body);
    setOpenRow(index);
  }

  if (numCols === 0) {
    return (
      <div className="table-outer">
        <div className="table-wrap">
          <table>{children}</table>
        </div>
      </div>
    );
  }

  const totalWidth = effectiveWidths.reduce((total, w) => total + w, 0);
  const colgroup = (
    <colgroup>
      {effectiveWidths.map((w, i) => (
        <col key={i} style={{ width: `${w}px` }} />
      ))}
    </colgroup>
  );
  const tableClass =
    [freezeFirst && "freeze-first", nowrap && "nowrap"]
      .filter(Boolean)
      .join(" ") || undefined;
  const shownRow =
    openRow !== null && rows.length > 0
      ? Math.min(openRow, rows.length - 1)
      : null;

  return (
    <div
      className="table-outer"
      ref={outerRef}
      style={{ "--table-width": `${totalWidth}px` } as CSSProperties}
      onMouseLeave={() => setHoverRow(null)}
    >
      <div className="table-sentinel table-sentinel-top" ref={topSentinelRef} />
      {pinned && head && (
        <div className="table-head-pin" aria-hidden>
          <div className="table-head-clip" ref={pinClipRef}>
            <table className={tableClass} style={{ width: totalWidth }}>
              {colgroup}
              {head}
            </table>
          </div>
        </div>
      )}
      <div
        className="table-wrap"
        ref={scrollerRef}
        onScroll={() => {
          syncScroll("body");
          measureColumns();
        }}
      >
        <div
          className="resizable-table-wrap"
          ref={wrapRef}
          onMouseMove={trackRow}
        >
          <table
            ref={tableRef}
            className={tableClass}
            style={{ width: totalWidth }}
          >
            {colgroup}
            {content}
          </table>
          {handleOffsets.map((off, i) =>
            // A frozen first column covers the dividers scrolled beneath it.
            freezeFirst && i > 0 && off <= handleOffsets[0] + 0.5 ? null : (
              <div
                key={i}
                className={`resize-handle${
                  i === numCols - 1 ? " resize-handle-last" : ""
                }`}
                style={{ left: `${off}px` }}
                onMouseDown={(e) => startDrag(i, e)}
                onDoubleClick={() => fitColumn(i)}
                aria-hidden
              />
            )
          )}
        </div>
      </div>
      {overflowing && (
        <div
          className="table-hscroll"
          ref={barRef}
          onScroll={() => syncScroll("bar")}
          aria-hidden
        >
          <div style={{ width: totalWidth }} />
        </div>
      )}
      <div
        className="table-sentinel table-sentinel-bottom"
        ref={bottomSentinelRef}
      />
      {hoverRow && rows[hoverRow.index] && (
        <button
          type="button"
          className="row-open"
          style={{ top: hoverRow.top, height: hoverRow.height }}
          onClick={() => showRow(hoverRow.index)}
          title="Open this row as a list of fields"
          aria-label={`Open row ${hoverRow.index + 1}`}
        >
          <span aria-hidden>⤢</span>
        </button>
      )}
      <div className="table-tools">
        <div className="table-tools-inner">
          {onNowrapChange && (
            <button
              type="button"
              className={nowrap ? "active" : undefined}
              aria-pressed={nowrap}
              onClick={() => onNowrapChange(!nowrap)}
              title={
                nowrap
                  ? "Wrap long cells"
                  : "One line per row (clip long cells)"
              }
              aria-label="One line per row"
            >
              <span aria-hidden>≡</span>
            </button>
          )}
          {activeSort && (
            <button
              type="button"
              onClick={() => setSort(null)}
              title="Clear sorting (back to the file's order)"
              aria-label="Clear sorting"
            >
              <span aria-hidden>⇅</span>
            </button>
          )}
          {hasExplicit && onWidthsReset && (
            <button
              type="button"
              onClick={onWidthsReset}
              title="Reset column widths to fit their content"
              aria-label="Reset column widths"
            >
              <span aria-hidden>↔</span>
            </button>
          )}
        </div>
      </div>
      {shownRow !== null && panelHost && (
        <RowPanel
          headers={headers}
          rows={rows}
          index={shownRow}
          container={panelHost}
          onIndexChange={setOpenRow}
          onClose={() => setOpenRow(null)}
        />
      )}
    </div>
  );
}

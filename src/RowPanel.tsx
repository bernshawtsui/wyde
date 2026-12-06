import { useEffect, useRef } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { createPortal } from "react-dom";

interface RowPanelProps {
  /** Header cell contents, one per column. */
  headers: ReactNode[];
  /** Cell contents for every row, in the order the table shows them. */
  rows: ReactNode[][];
  /** Which row is shown. */
  index: number;
  /** Where to mount the panel (the pane), so it sits beside the document. */
  container: Element;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}

/**
 * One table row laid out top to bottom — each column's header with that
 * row's cell under it — for tables too wide to read across. Read-only:
 * cells are still edited in the table.
 */
export function RowPanel({
  headers,
  rows,
  index,
  container,
  onIndexChange,
  onClose,
}: RowPanelProps) {
  const panelRef = useRef<HTMLElement>(null);
  const row = rows[index];
  const hasPrev = index > 0;
  const hasNext = index < rows.length - 1;

  // Take focus so the arrow keys and Esc work straight away.
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
  }, []);

  // Each row starts at its first field.
  useEffect(() => {
    const body = panelRef.current?.querySelector(".row-panel-body");
    if (body) body.scrollTop = 0;
  }, [index]);

  function onKeyDown(e: ReactKeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowUp" || e.key === "k") {
      e.preventDefault();
      if (hasPrev) onIndexChange(index - 1);
    } else if (e.key === "ArrowDown" || e.key === "j") {
      e.preventDefault();
      if (hasNext) onIndexChange(index + 1);
    }
  }

  if (!row) return null;

  return createPortal(
    <aside
      className="row-panel"
      ref={panelRef}
      role="dialog"
      aria-label={`Row ${index + 1} of ${rows.length}`}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      // Clicks here are not clicks on the document underneath.
      onMouseDown={(e) => e.stopPropagation()}
    >
      <header className="row-panel-head">
        <span className="row-panel-title">
          Row {index + 1} <span className="muted">of {rows.length}</span>
        </span>
        <button
          type="button"
          onClick={() => onIndexChange(index - 1)}
          disabled={!hasPrev}
          title="Previous row (↑)"
          aria-label="Previous row"
        >
          ↑
        </button>
        <button
          type="button"
          onClick={() => onIndexChange(index + 1)}
          disabled={!hasNext}
          title="Next row (↓)"
          aria-label="Next row"
        >
          ↓
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Close (Esc)"
          aria-label="Close row view"
        >
          ✕
        </button>
      </header>
      {/* `content` so links, code and images look as they do in the page. */}
      <dl className="row-panel-body content">
        {headers.map((header, col) => (
          <div className="row-field" key={col}>
            <dt>{header}</dt>
            <dd>{row[col]}</dd>
          </div>
        ))}
      </dl>
    </aside>,
    container
  );
}

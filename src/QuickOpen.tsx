import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { fuzzyRank } from "./lib/fuzzy";

export interface QuickOpenItem {
  /** Absolute path to open. */
  path: string;
  /** What is shown and matched: a path relative to the folder, usually. */
  label: string;
  kind: "file" | "folder";
}

interface QuickOpenProps {
  items: QuickOpenItem[];
  placeholder: string;
  onPick: (item: QuickOpenItem) => void;
  onClose: () => void;
}

/** More than anyone reads; keeps typing instant in a very large folder. */
const MAX_SHOWN = 50;

/** `label` with the matched characters marked and the directory dimmed. */
function renderLabel(label: string, positions: number[]): ReactNode {
  const matched = new Set(positions);
  const nameStart = label.lastIndexOf("/") + 1;
  const out: ReactNode[] = [];
  let i = 0;
  while (i < label.length) {
    const isMatch = matched.has(i);
    const inName = i >= nameStart;
    let j = i + 1;
    while (
      j < label.length &&
      matched.has(j) === isMatch &&
      j >= nameStart === inName
    ) {
      j++;
    }
    const text = label.slice(i, j);
    const className = inName ? undefined : "quick-open-dir";
    out.push(
      isMatch ? (
        <mark key={i} className={className}>
          {text}
        </mark>
      ) : (
        <span key={i} className={className}>
          {text}
        </span>
      )
    );
    i = j;
  }
  return out;
}

/**
 * ⌘P: type a few characters of a file's name to open it. ↑/↓ to choose,
 * Enter to open, Esc to dismiss.
 */
export function QuickOpen({
  items,
  placeholder,
  onPick,
  onClose,
}: QuickOpenProps) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const results = useMemo(
    () => fuzzyRank(query, items, (item) => item.label, MAX_SHOWN),
    [query, items]
  );
  const index = Math.min(selected, Math.max(0, results.length - 1));

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [index, results]);

  function onKeyDown(e: ReactKeyboardEvent) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelected(Math.min(index + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelected(Math.max(index - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = results[index];
      if (hit) onPick(hit.item);
    }
  }

  return (
    <div className="quick-open-backdrop" onMouseDown={onClose}>
      <div
        className="quick-open"
        role="dialog"
        aria-label="Quick open"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          type="text"
          value={query}
          placeholder={placeholder}
          aria-label="Quick open"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected(0);
          }}
          onKeyDown={onKeyDown}
        />
        <div className="quick-open-list" role="listbox" ref={listRef}>
          {results.length === 0 && (
            <div className="quick-open-empty">
              {items.length === 0 ? "nothing to open yet" : "no matches"}
            </div>
          )}
          {results.map(({ item, match }, i) => (
            <div
              key={`${item.kind}:${item.path}`}
              role="option"
              aria-selected={i === index}
              className={`quick-open-item${i === index ? " selected" : ""}`}
              title={item.path}
              onMouseMove={() => setSelected(i)}
              onClick={() => onPick(item)}
            >
              <span className="quick-open-label">
                {renderLabel(item.label, match.positions)}
              </span>
              {item.kind === "folder" && (
                <span className="quick-open-kind">folder</span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

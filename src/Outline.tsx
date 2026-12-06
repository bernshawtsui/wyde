import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

interface OutlineProps {
  /** The pane body; the active tab's content is looked up inside it. */
  containerRef: RefObject<HTMLDivElement | null>;
  /** Path of the tab being outlined. */
  path: string;
  /** Its text — the outline is rebuilt when this changes. */
  source: string;
  /** Called just before jumping, so the app can remember where you were. */
  onBeforeJump: () => void;
}

interface Heading {
  level: number;
  text: string;
}

/** How far below the top of the view a heading still counts as "current". */
const CURRENT_MARGIN_PX = 32;

function findContent(container: HTMLElement, path: string): HTMLElement | null {
  for (const el of container.querySelectorAll<HTMLElement>(
    ".content[data-path]"
  )) {
    if (el.dataset.path === path) return el;
  }
  return null;
}

/**
 * The document's headings as a clickable list beside it, with the section
 * currently being read marked. Built from the rendered page, so it shows
 * exactly the headings the reader sees (including ones written as HTML).
 */
export function Outline({
  containerRef,
  path,
  source,
  onBeforeJump,
}: OutlineProps) {
  const [headings, setHeadings] = useState<Heading[]>([]);
  const [current, setCurrent] = useState(-1);
  const elementsRef = useRef<HTMLElement[]>([]);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    const content = container ? findContent(container, path) : null;
    if (!content) {
      elementsRef.current = [];
      setHeadings([]);
      return;
    }
    const elements = Array.from(
      content.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")
    ).filter((el) => !el.closest(".table-head-pin"));
    elementsRef.current = elements;
    setHeadings(
      elements.map((el) => ({
        level: Number(el.tagName.slice(1)),
        text: (el.textContent ?? "").trim(),
      }))
    );

    let frame = 0;
    const update = () => {
      frame = 0;
      const top = content.getBoundingClientRect().top + CURRENT_MARGIN_PX;
      let index = -1;
      for (let i = 0; i < elements.length; i++) {
        if (elements[i].getBoundingClientRect().top <= top) index = i;
        else break;
      }
      setCurrent(index);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    content.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      content.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [containerRef, path, source]);

  // Keep the marked heading in view in a long outline.
  useEffect(() => {
    const item = listRef.current?.querySelector<HTMLElement>(".current");
    item?.scrollIntoView?.({ block: "nearest" });
  }, [current]);

  const topLevel = headings.reduce((min, h) => Math.min(min, h.level), 6);

  return (
    <nav className="outline" aria-label="Outline">
      <div className="outline-header">Outline</div>
      <div className="outline-list" ref={listRef}>
        {headings.length === 0 && <div className="empty">no headings</div>}
        {headings.map((heading, i) => (
          <button
            type="button"
            key={i}
            className={`outline-item${i === current ? " current" : ""}`}
            style={{ paddingLeft: 12 + (heading.level - topLevel) * 12 }}
            title={heading.text}
            onClick={() => {
              const el = elementsRef.current[i];
              if (!el) return;
              onBeforeJump();
              el.scrollIntoView({ block: "start", inline: "nearest" });
            }}
          >
            {heading.text || "(untitled)"}
          </button>
        ))}
      </div>
    </nav>
  );
}

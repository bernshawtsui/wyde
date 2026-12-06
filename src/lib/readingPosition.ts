import type { ReadingPosition } from "./session";

/**
 * Reading position is stored as "which top-level block is at the top of the
 * view, and how far through it" rather than a pixel offset: pixels go stale
 * the moment the window is resized and the text reflows.
 */

function blocksOf(content: HTMLElement): HTMLElement[] {
  // `.content` > `.content-inner` > one element per block.
  const inner = content.firstElementChild;
  return inner ? (Array.from(inner.children) as HTMLElement[]) : [];
}

/** Rects include CSS zoom and scroll offsets don't; this converts. */
function zoomOf(content: HTMLElement, rect: DOMRect): number {
  return content.offsetHeight > 0 ? rect.height / content.offsetHeight : 1;
}

/**
 * Limits of {@link ReadingPosition.frac}: 0 to 1 is within the block; below
 * 0 is in the space above it (margins, the page's top padding), still
 * measured in block heights.
 */
export const MIN_FRAC = -50;
export function clampFrac(frac: number): number {
  return Math.min(1, Math.max(MIN_FRAC, frac));
}

/** Where `content` (a tab's scrolling element) is scrolled to right now. */
export function readPosition(content: HTMLElement): ReadingPosition | null {
  const view = content.getBoundingClientRect();
  if (view.height <= 0) return null; // hidden tab: nothing to measure
  if (content.scrollTop <= 0) return { block: 0, frac: 0 };
  const blocks = blocksOf(content);
  for (let i = 0; i < blocks.length; i++) {
    const rect = blocks[i].getBoundingClientRect();
    if (rect.height <= 0 || rect.bottom <= view.top + 1) continue;
    // Negative when the view starts in the space above the block.
    const frac = (view.top - rect.top) / rect.height;
    // Five places: a long table is one block thousands of pixels tall.
    return { block: i, frac: Math.round(clampFrac(frac) * 1e5) / 1e5 };
  }
  return null;
}

/** Scroll `content` to `position`. False when it can't be measured yet. */
export function applyPosition(
  content: HTMLElement,
  position: ReadingPosition
): boolean {
  const view = content.getBoundingClientRect();
  if (view.height <= 0) return false;
  if (position.block === 0 && position.frac === 0) {
    // The very top, above the first block's margin and the page padding.
    if (content.scrollTop !== 0) content.scrollTop = 0;
    return true;
  }
  const blocks = blocksOf(content);
  if (blocks.length === 0) return false;
  const block = blocks[Math.min(position.block, blocks.length - 1)];
  const rect = block.getBoundingClientRect();
  const delta = rect.top + position.frac * rect.height - view.top;
  if (Math.abs(delta) >= 1) content.scrollTop += delta / zoomOf(content, view);
  return true;
}

/** How long a restored position is held against late layout changes. */
const HOLD_MS = 2500;

/**
 * Scroll to `position` and keep it there while the page settles: images and
 * diagrams finish loading after the first paint and push everything below
 * them down. Lets go as soon as the reader scrolls, clicks or types, or
 * after a couple of seconds. Returns a function that lets go early.
 */
export function holdPosition(
  content: HTMLElement,
  position: ReadingPosition
): () => void {
  applyPosition(content, position);
  const inner = content.firstElementChild;
  if (!inner || typeof ResizeObserver === "undefined") return () => {};
  let released = false;
  const observer = new ResizeObserver(() => {
    if (!released) applyPosition(content, position);
  });
  const events = ["wheel", "touchstart", "mousedown", "keydown"] as const;
  const release = () => {
    if (released) return;
    released = true;
    observer.disconnect();
    clearTimeout(timer);
    for (const type of events) window.removeEventListener(type, release, true);
  };
  const timer = setTimeout(release, HOLD_MS);
  for (const type of events) {
    window.addEventListener(type, release, { capture: true, passive: true });
  }
  observer.observe(inner);
  return release;
}

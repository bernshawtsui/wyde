/**
 * Publishes a tab's width to its styles as `--pane-width`, so the page can
 * lay itself out against the pane it's in (prose column centred, tables
 * using the full width) however the window, sidebar or split is arranged.
 *
 * CSS container queries (`cqw`) would do this without script, but in the
 * WebKit that ships with macOS 15, nodes added inside a size container are
 * left out of one layout pass. The page is momentarily shorter, and a
 * scroll position near its end gets pulled back for good.
 */
export function syncPaneWidth(content: HTMLElement | null): void {
  if (!content) return;
  const width = content.clientWidth;
  if (width <= 0) return; // hidden tab: keep the last known width
  const value = `${width}px`;
  if (content.style.getPropertyValue("--pane-width") !== value) {
    content.style.setProperty("--pane-width", value);
  }
}

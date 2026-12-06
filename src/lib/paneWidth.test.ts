import { describe, expect, it, vi } from "vitest";
import { syncPaneWidth } from "./paneWidth";

function contentOf(width: number) {
  const el = document.createElement("div");
  let current = width;
  Object.defineProperty(el, "clientWidth", { get: () => current });
  return {
    el,
    resize: (w: number) => {
      current = w;
    },
  };
}

describe("syncPaneWidth", () => {
  it("publishes the element's width as --pane-width", () => {
    const { el, resize } = contentOf(812);
    syncPaneWidth(el);
    expect(el.style.getPropertyValue("--pane-width")).toBe("812px");
    resize(640);
    syncPaneWidth(el);
    expect(el.style.getPropertyValue("--pane-width")).toBe("640px");
  });

  it("keeps the last width while the tab is hidden", () => {
    const { el, resize } = contentOf(812);
    syncPaneWidth(el);
    resize(0);
    syncPaneWidth(el);
    expect(el.style.getPropertyValue("--pane-width")).toBe("812px");
  });

  it("does not touch styles when nothing changed", () => {
    const { el } = contentOf(500);
    syncPaneWidth(el);
    const set = vi.spyOn(el.style, "setProperty");
    syncPaneWidth(el);
    expect(set).not.toHaveBeenCalled();
  });

  it("ignores a missing element", () => {
    expect(() => syncPaneWidth(null)).not.toThrow();
  });
});

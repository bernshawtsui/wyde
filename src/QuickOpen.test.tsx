import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QuickOpen, type QuickOpenItem } from "./QuickOpen";

const ITEMS: QuickOpenItem[] = [
  { path: "/docs/readme.md", label: "readme.md", kind: "file" },
  { path: "/docs/guide/setup.md", label: "guide/setup.md", kind: "file" },
  { path: "/docs/src/app.ts", label: "src/app.ts", kind: "file" },
  { path: "/work/notes", label: "/work/notes", kind: "folder" },
];

function setup(items = ITEMS) {
  const onPick = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <QuickOpen
      items={items}
      placeholder="Open a file by name…"
      onPick={onPick}
      onClose={onClose}
    />
  );
  const input = screen.getByRole("textbox", { name: "Quick open" });
  const options = () =>
    screen.queryAllByRole("option").map((o) => o.textContent);
  const selected = () =>
    screen
      .queryAllByRole("option")
      .find((o) => o.getAttribute("aria-selected") === "true")?.textContent;
  const type = (value: string) =>
    fireEvent.change(input, { target: { value } });
  return { ...view, input, options, selected, type, onPick, onClose };
}

describe("QuickOpen", () => {
  it("focuses the input and lists everything before anything is typed", () => {
    const { input, options, selected } = setup();
    expect(document.activeElement).toBe(input);
    expect(options()).toEqual([
      "readme.md",
      "guide/setup.md",
      "src/app.ts",
      "/work/notesfolder",
    ]);
    expect(selected()).toBe("readme.md");
  });

  it("narrows to fuzzy matches and marks the matched letters", () => {
    const { options, type, container } = setup();
    type("apts");
    expect(options()).toEqual(["src/app.ts"]);
    const marked = Array.from(container.querySelectorAll("mark"))
      .map((m) => m.textContent)
      .join("");
    expect(marked).toBe("apts");
  });

  it("opens the selected item with Enter", () => {
    const { input, type, onPick } = setup();
    type("setup");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onPick).toHaveBeenCalledWith(ITEMS[1]);
  });

  it("moves the selection with the arrow keys, stopping at the ends", () => {
    const { input, selected, onPick } = setup();
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(selected()).toBe("readme.md");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(selected()).toBe("src/app.ts");
    for (let i = 0; i < 5; i++) fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(selected()).toBe("/work/notesfolder");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onPick).toHaveBeenCalledWith(ITEMS[3]);
  });

  it("goes back to the best match when the query changes", () => {
    const { input, selected, type } = setup();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    type("md");
    expect(selected()).toBe("readme.md");
  });

  it("opens an item on click", () => {
    const { onPick } = setup();
    fireEvent.click(screen.getByText("app.ts"));
    expect(onPick).toHaveBeenCalledWith(ITEMS[2]);
  });

  it("says so when nothing matches, and Enter does nothing", () => {
    const { input, type, onPick, options } = setup();
    type("zzzz");
    expect(options()).toEqual([]);
    expect(screen.getByText("no matches")).toBeTruthy();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onPick).not.toHaveBeenCalled();
  });

  it("explains an empty list", () => {
    setup([]);
    expect(screen.getByText("nothing to open yet")).toBeTruthy();
  });

  it("closes on Esc and on a click outside, but not inside", () => {
    const { input, onClose, container } = setup();
    fireEvent.mouseDown(screen.getByRole("dialog"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(container.querySelector(".quick-open-backdrop")!);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("leaves Enter alone while an input method is composing", () => {
    const { input, onPick } = setup();
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    expect(onPick).not.toHaveBeenCalled();
  });
});

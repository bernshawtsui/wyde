import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ResizableTable } from "./ResizableTable";

class TestResizeObserver implements ResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.classList.remove("resizing");
  window.getSelection()?.removeAllRanges();
});

const ROWS = [
  ["beta", "10", "x"],
  ["alpha", "9", ""],
  ["gamma", "1,000", "y"],
];

function renderTable(
  props: Partial<Parameters<typeof ResizableTable>[0]> = {},
  rows = ROWS
) {
  const ui = (r: string[][]) => (
    <div className="pane-body">
      <ResizableTable widths={undefined} onWidthsChange={() => {}} {...props}>
        <thead>
          <tr>
            <th>name</th>
            <th>count</th>
            <th>
              <em>flag</em>
            </th>
          </tr>
        </thead>
        <tbody>
          {r.map((cells) => (
            <tr key={cells[0]}>
              {cells.map((cell, i) => (
                <td key={i}>{i === 0 ? <code>{cell}</code> : cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </ResizableTable>
    </div>
  );
  const view = render(ui(rows));
  return { ...view, rerenderRows: (r: string[][]) => view.rerender(ui(r)) };
}

const table = (container: HTMLElement) =>
  container.querySelector<HTMLTableElement>(".table-wrap table")!;
const names = (container: HTMLElement) =>
  Array.from(table(container).querySelectorAll("tbody tr")).map(
    (tr) => tr.children[0].textContent
  );
const header = (container: HTMLElement, text: string) =>
  Array.from(table(container).querySelectorAll("thead th")).find(
    (th) => th.textContent === text
  ) as HTMLElement;

describe("ResizableTable sorting", () => {
  it("shows rows in the file's order until a header is clicked", () => {
    const { container } = renderTable();
    expect(names(container)).toEqual(["beta", "alpha", "gamma"]);
    expect(header(container, "name").getAttribute("aria-sort")).toBe("none");
    expect(screen.queryByRole("button", { name: "Clear sorting" })).toBeNull();
  });

  it("cycles ascending, descending, then back to the file's order", () => {
    const { container } = renderTable();
    fireEvent.click(header(container, "name"));
    expect(names(container)).toEqual(["alpha", "beta", "gamma"]);
    expect(header(container, "name").getAttribute("aria-sort")).toBe(
      "ascending"
    );
    fireEvent.click(header(container, "name"));
    expect(names(container)).toEqual(["gamma", "beta", "alpha"]);
    expect(header(container, "name").getAttribute("aria-sort")).toBe(
      "descending"
    );
    fireEvent.click(header(container, "name"));
    expect(names(container)).toEqual(["beta", "alpha", "gamma"]);
    expect(header(container, "name").getAttribute("aria-sort")).toBe("none");
  });

  it("sorts numbers by value and keeps empty cells last", () => {
    const { container } = renderTable();
    fireEvent.click(header(container, "count"));
    expect(names(container)).toEqual(["alpha", "beta", "gamma"]);
    fireEvent.click(header(container, "count"));
    expect(names(container)).toEqual(["gamma", "beta", "alpha"]);

    fireEvent.click(header(container, "flag"));
    expect(names(container)).toEqual(["beta", "gamma", "alpha"]);
    fireEvent.click(header(container, "flag"));
    expect(names(container)).toEqual(["gamma", "beta", "alpha"]);
    // Only one column is sorted at a time.
    expect(header(container, "count").getAttribute("aria-sort")).toBe("none");
  });

  it("moves the existing rows rather than recreating them", () => {
    const { container } = renderTable();
    const before = Array.from(table(container).querySelectorAll("tbody tr"));
    fireEvent.click(header(container, "name"));
    const after = Array.from(table(container).querySelectorAll("tbody tr"));
    expect(new Set(after)).toEqual(new Set(before));
    expect(after[0]).toBe(before[1]);
  });

  it("offers a way back to the file's order", () => {
    const { container } = renderTable();
    fireEvent.click(header(container, "name"));
    fireEvent.click(screen.getByRole("button", { name: "Clear sorting" }));
    expect(names(container)).toEqual(["beta", "alpha", "gamma"]);
    expect(screen.queryByRole("button", { name: "Clear sorting" })).toBeNull();
  });

  it("keeps the sort when the rows change", () => {
    const { container, rerenderRows } = renderTable();
    fireEvent.click(header(container, "name"));
    rerenderRows([...ROWS, ["aardvark", "3", ""]]);
    expect(names(container)).toEqual(["aardvark", "alpha", "beta", "gamma"]);
  });

  it("does not sort on the click that ends a column drag or a selection", () => {
    const { container } = renderTable();
    document.body.classList.add("resizing");
    fireEvent.click(header(container, "name"));
    expect(names(container)).toEqual(["beta", "alpha", "gamma"]);
    document.body.classList.remove("resizing");

    const range = document.createRange();
    range.selectNodeContents(header(container, "name"));
    window.getSelection()?.addRange(range);
    fireEvent.click(header(container, "name"));
    expect(names(container)).toEqual(["beta", "alpha", "gamma"]);
  });
});

describe("ResizableTable tools", () => {
  it("toggles one-line rows through the owner", () => {
    const onNowrapChange = vi.fn();
    const { container, rerender } = render(
      <ResizableTable
        widths={undefined}
        onWidthsChange={() => {}}
        onNowrapChange={onNowrapChange}
      >
        <thead>
          <tr>
            <th>a</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>1</td>
          </tr>
        </tbody>
      </ResizableTable>
    );
    const button = screen.getByRole("button", { name: "One line per row" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(table(container).classList.contains("nowrap")).toBe(false);
    fireEvent.click(button);
    expect(onNowrapChange).toHaveBeenCalledWith(true);

    rerender(
      <ResizableTable
        widths={undefined}
        onWidthsChange={() => {}}
        nowrap
        onNowrapChange={onNowrapChange}
      >
        <thead>
          <tr>
            <th>a</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>1</td>
          </tr>
        </tbody>
      </ResizableTable>
    );
    expect(table(container).classList.contains("nowrap")).toBe(true);
    const pressed = screen.getByRole("button", { name: "One line per row" });
    expect(pressed.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(pressed);
    expect(onNowrapChange).toHaveBeenLastCalledWith(false);
  });

  it("offers a width reset only when widths were chosen by hand", () => {
    const onWidthsReset = vi.fn();
    renderTable({ onWidthsReset });
    expect(
      screen.queryByRole("button", { name: "Reset column widths" })
    ).toBeNull();

    renderTable({ widths: [100, 100, 100], onWidthsReset });
    fireEvent.click(
      screen.getByRole("button", { name: "Reset column widths" })
    );
    expect(onWidthsReset).toHaveBeenCalledTimes(1);
  });
});

describe("ResizableTable row view", () => {
  function openRow(container: HTMLElement, index: number) {
    const row = table(container).querySelectorAll("tbody tr")[index];
    fireEvent.mouseMove(row.children[1]);
    fireEvent.click(
      screen.getByRole("button", { name: `Open row ${index + 1}` })
    );
    return screen.getByRole("dialog");
  }
  const fields = (panel: HTMLElement) =>
    Array.from(panel.querySelectorAll(".row-field")).map((f) => [
      f.querySelector("dt")!.textContent,
      f.querySelector("dd")!.textContent,
    ]);

  it("has no row handle until the pointer is over a row", () => {
    const { container } = renderTable();
    expect(container.querySelector(".row-open")).toBeNull();
    fireEvent.mouseMove(header(container, "name"));
    expect(container.querySelector(".row-open")).toBeNull();
    fireEvent.mouseMove(table(container).querySelector("tbody td")!);
    expect(container.querySelector(".row-open")).not.toBeNull();
    fireEvent.mouseLeave(container.querySelector(".table-outer")!);
    expect(container.querySelector(".row-open")).toBeNull();
  });

  it("shows the row's cells under their headers, beside the document", () => {
    const { container } = renderTable();
    const panel = openRow(container, 1);
    expect(panel.getAttribute("aria-label")).toBe("Row 2 of 3");
    expect(fields(panel)).toEqual([
      ["name", "alpha"],
      ["count", "9"],
      ["flag", ""],
    ]);
    // Cell and header markup comes along.
    expect(panel.querySelector("dd code")!.textContent).toBe("alpha");
    expect(panel.querySelector("dt em")!.textContent).toBe("flag");
    // Mounted in the pane, not inside the scrolling table.
    expect(panel.parentElement).toBe(container.querySelector(".pane-body"));
    expect(panel.closest(".table-outer")).toBeNull();
  });

  it("steps through rows with the buttons and the keyboard", () => {
    const { container } = renderTable();
    const panel = openRow(container, 0);
    const title = () => screen.getByRole("dialog").getAttribute("aria-label");
    const prev = within(panel).getByRole("button", { name: "Previous row" });
    const next = within(panel).getByRole("button", { name: "Next row" });
    expect((prev as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(next);
    expect(title()).toBe("Row 2 of 3");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowDown" });
    expect(title()).toBe("Row 3 of 3");
    expect(
      (
        within(screen.getByRole("dialog")).getByRole("button", {
          name: "Next row",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "j" });
    expect(title()).toBe("Row 3 of 3");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "k" });
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowUp" });
    expect(title()).toBe("Row 1 of 3");
    // ⌘-combinations belong to the app.
    fireEvent.keyDown(screen.getByRole("dialog"), {
      key: "ArrowDown",
      metaKey: true,
    });
    expect(title()).toBe("Row 1 of 3");
  });

  it("closes with Esc or the close button", () => {
    const { container } = renderTable();
    openRow(container, 0);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    openRow(container, 2);
    fireEvent.click(screen.getByRole("button", { name: "Close row view" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("follows the order on screen when the table is sorted", () => {
    const { container } = renderTable();
    fireEvent.click(header(container, "name"));
    const panel = openRow(container, 0);
    expect(fields(panel)[0]).toEqual(["name", "alpha"]);
    fireEvent.keyDown(panel, { key: "ArrowDown" });
    expect(fields(screen.getByRole("dialog"))[0]).toEqual(["name", "beta"]);
  });

  it("stays within the table when rows are removed", () => {
    const { container, rerenderRows } = renderTable();
    openRow(container, 2);
    rerenderRows(ROWS.slice(0, 2));
    expect(screen.getByRole("dialog").getAttribute("aria-label")).toBe(
      "Row 2 of 2"
    );
    rerenderRows([]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

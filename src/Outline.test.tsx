import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { Outline } from "./Outline";

afterEach(() => {
  vi.restoreAllMocks();
});

function Harness({
  html,
  path = "/docs/a.md",
  onBeforeJump = () => {},
}: {
  html: string;
  path?: string;
  onBeforeJump?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref}>
      <div className="content" data-path="/docs/other.md">
        <h1>Not this one</h1>
      </div>
      <div
        className="content"
        data-path="/docs/a.md"
        dangerouslySetInnerHTML={{ __html: html }}
      />
      <Outline
        containerRef={ref}
        path={path}
        source={html}
        onBeforeJump={onBeforeJump}
      />
    </div>
  );
}

const DOC = `
  <h1>Title</h1><p>intro</p>
  <h2>First</h2><p>text</p>
  <h3>Detail <code>x</code></h3>
  <div class="table-head-pin"><h2>Pinned copy</h2></div>
  <h2>Second</h2>`;

const items = () =>
  screen.getAllByRole("button").map((b) => b.textContent ?? "");

/** happy-dom has no layout: place each heading by hand. */
function placeHeadings(container: HTMLElement, tops: number[]) {
  const content = container.querySelector<HTMLElement>(
    '.content[data-path="/docs/a.md"]'
  )!;
  vi.spyOn(content, "getBoundingClientRect").mockReturnValue({
    top: 100,
  } as DOMRect);
  const headings = Array.from(
    content.querySelectorAll<HTMLElement>("h1, h2, h3")
  ).filter((h) => !h.closest(".table-head-pin"));
  headings.forEach((h, i) => {
    vi.spyOn(h, "getBoundingClientRect").mockImplementation(
      () => ({ top: tops[i] }) as DOMRect
    );
  });
  return { content, headings };
}

describe("Outline", () => {
  it("lists the headings of the tab it is for, as they are rendered", () => {
    render(<Harness html={DOC} />);
    expect(items()).toEqual(["Title", "First", "Detail x", "Second"]);
  });

  it("indents by heading level, relative to the shallowest", () => {
    render(<Harness html="<h2>A</h2><h4>B</h4><h3>C</h3>" />);
    const pad = screen
      .getAllByRole("button")
      .map((b) => parseInt(b.style.paddingLeft, 10));
    expect(pad[1] - pad[0]).toBe(2 * (pad[2] - pad[0]));
    expect(pad[2]).toBeGreaterThan(pad[0]);
  });

  it("says when there are no headings", () => {
    render(<Harness html="<p>just text</p>" />);
    expect(screen.getByText("no headings")).toBeTruthy();
    expect(screen.queryAllByRole("button")).toEqual([]);
  });

  it("is empty for a tab that is not on screen", () => {
    render(<Harness html={DOC} path="/docs/missing.md" />);
    expect(screen.getByText("no headings")).toBeTruthy();
  });

  it("rebuilds when the document changes", () => {
    const { rerender } = render(<Harness html={DOC} />);
    rerender(<Harness html="<h1>Renamed</h1><h2>Only</h2>" />);
    expect(items()).toEqual(["Renamed", "Only"]);
  });

  it("jumps to a heading, telling the app first", () => {
    const order: string[] = [];
    const { container } = render(
      <Harness html={DOC} onBeforeJump={() => order.push("before")} />
    );
    const { headings } = placeHeadings(container, [0, 0, 0, 0]);
    headings[3].scrollIntoView = vi.fn(() => order.push("scrolled"));
    fireEvent.click(screen.getByRole("button", { name: "Second" }));
    expect(order).toEqual(["before", "scrolled"]);
  });

  it("marks the section being read and follows scrolling", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
      frames.push(cb)
    );
    const { container } = render(<Harness html={DOC} />);
    const current = () =>
      container.querySelector(".outline-item.current")?.textContent ?? null;
    const content = container.querySelector<HTMLElement>(
      '.content[data-path="/docs/a.md"]'
    )!;
    const scrollTo = (tops: number[]) => {
      vi.restoreAllMocks();
      placeHeadings(container, tops);
      act(() => {
        fireEvent.scroll(content);
        for (const frame of frames.splice(0)) frame(0);
      });
    };

    // Nothing has reached the top of the view (at y = 100) yet.
    scrollTo([150, 400, 600, 900]);
    expect(current()).toBeNull();
    scrollTo([-300, 110, 300, 700]);
    expect(current()).toBe("First");
    scrollTo([-900, -500, -200, 131]);
    expect(current()).toBe("Second");
    vi.unstubAllGlobals();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { TabContent, type Tab } from "./TabContent";

const position = vi.hoisted(() => ({
  hold: vi.fn(),
  release: vi.fn(),
  read: vi.fn(),
}));

vi.mock("./hooks/useFileWatcher", () => ({ useFileWatcher: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string) => `asset://localhost/${path}`,
}));
// happy-dom lays nothing out, so where the page "is" is supplied here.
vi.mock("./lib/readingPosition", () => ({
  holdPosition: position.hold,
  readPosition: position.read,
}));

const path = "/notes/project/readme.md";

function setup(overrides: Partial<Tab> = {}, isActive = true) {
  const props = {
    tab: {
      path,
      kind: "markdown" as const,
      source: "# Title\n\ntext\n\n## Details\n\nmore",
      tables: {},
      ...overrides,
    },
    isActive,
    onSourceCommit: vi.fn(),
    onTableChange: vi.fn(),
    onPositionChange: vi.fn(),
    onEditStart: vi.fn(),
    onEditEnd: vi.fn(),
    onWatcherChange: vi.fn(),
    onOpenFile: vi.fn(),
    onOpenUrl: vi.fn(),
  };
  const view = render(<TabContent {...props} />);
  const content = view.container.querySelector<HTMLElement>(".content")!;
  return { ...view, props, content };
}

beforeEach(() => {
  position.hold.mockReset().mockReturnValue(position.release);
  position.release.mockReset();
  position.read.mockReset().mockReturnValue({ block: 2, frac: 0.5 });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("TabContent reading position", () => {
  it("goes to the position it was opened at, once", () => {
    const at = { block: 4, frac: 0.25 };
    const { props, rerender, content } = setup({
      navigation: { id: 1, position: at },
    });
    expect(position.hold).toHaveBeenCalledTimes(1);
    expect(position.hold).toHaveBeenCalledWith(content, at);

    rerender(<TabContent {...props} isActive={false} />);
    rerender(<TabContent {...props} />);
    rerender(
      <TabContent {...props} tab={{ ...props.tab, source: "# Edited" }} />
    );
    expect(position.hold).toHaveBeenCalledTimes(1);
  });

  it("goes again for a new request, letting go of the old one", () => {
    const { props, rerender } = setup({
      navigation: { id: 1, position: { block: 4, frac: 0 } },
    });
    const next = { block: 9, frac: 0 };
    rerender(
      <TabContent
        {...props}
        tab={{ ...props.tab, navigation: { id: 2, position: next } }}
      />
    );
    expect(position.release).toHaveBeenCalledTimes(1);
    expect(position.hold).toHaveBeenCalledTimes(2);
    expect(position.hold.mock.calls[1][1]).toEqual(next);
  });

  it("waits until the tab is shown", () => {
    const at = { block: 4, frac: 0 };
    const { props, rerender } = setup(
      { navigation: { id: 1, position: at } },
      false
    );
    expect(position.hold).not.toHaveBeenCalled();
    rerender(<TabContent {...props} isActive />);
    expect(position.hold).toHaveBeenCalledTimes(1);
  });

  it("prefers a position over a heading link", () => {
    const scroll = vi
      .spyOn(HTMLElement.prototype, "scrollIntoView")
      .mockImplementation(() => {});
    setup({
      navigation: { id: 1, hash: "#details", position: { block: 1, frac: 0 } },
    });
    expect(position.hold).toHaveBeenCalledTimes(1);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("restores the position in files that are not markdown too", () => {
    const at = { block: 0, frac: 0.6 };
    const { content } = setup({
      path: "/notes/project/query.sql",
      kind: "sql",
      source: "SELECT 1",
      navigation: { id: 1, position: at },
    });
    expect(position.hold).toHaveBeenCalledWith(content, at);
  });

  it("lets go when the tab goes away", () => {
    const { unmount } = setup({
      navigation: { id: 1, position: { block: 4, frac: 0 } },
    });
    unmount();
    expect(position.release).toHaveBeenCalled();
  });

  it("still ends up holding the position under React's strict mode", () => {
    const tab: Tab = {
      path,
      kind: "markdown",
      source: "# Title",
      tables: {},
      navigation: { id: 1, position: { block: 4, frac: 0 } },
    };
    const noop = () => {};
    render(
      <StrictMode>
        <TabContent
          tab={tab}
          isActive
          onSourceCommit={noop}
          onTableChange={noop}
          onEditStart={noop}
          onEditEnd={noop}
          onWatcherChange={noop}
          onOpenFile={noop}
          onOpenUrl={noop}
        />
      </StrictMode>
    );
    // Applied, released by the simulated unmount, then applied again: the
    // last thing to happen must be a hold, not a release.
    expect(position.hold).toHaveBeenCalledTimes(2);
    expect(position.hold.mock.invocationCallOrder.at(-1)!).toBeGreaterThan(
      position.release.mock.invocationCallOrder.at(-1)!
    );
  });

  it("reports where the reader is shortly after they stop scrolling", () => {
    vi.useFakeTimers();
    const { props, content } = setup();
    fireEvent.scroll(content);
    vi.advanceTimersByTime(100);
    fireEvent.scroll(content);
    vi.advanceTimersByTime(200);
    expect(props.onPositionChange).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(props.onPositionChange).toHaveBeenCalledTimes(1);
    expect(props.onPositionChange).toHaveBeenCalledWith(path, {
      block: 2,
      frac: 0.5,
    });
  });

  it("reports nothing for a tab it cannot measure", () => {
    vi.useFakeTimers();
    position.read.mockReturnValue(null);
    const { props, content } = setup();
    fireEvent.scroll(content);
    vi.advanceTimersByTime(1000);
    expect(props.onPositionChange).not.toHaveBeenCalled();
  });

  it("publishes its width for the page layout", async () => {
    const width = vi
      .spyOn(HTMLElement.prototype, "clientWidth", "get")
      .mockReturnValue(733);
    const { content } = setup();
    await waitFor(() =>
      expect(content.style.getPropertyValue("--pane-width")).toBe("733px")
    );
    width.mockRestore();
  });
});

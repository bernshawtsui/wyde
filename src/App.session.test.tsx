import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import App from "./App";
import type { LoadedFile } from "./fs";
import { useDragDropFolder } from "./hooks/useDragDropFolder";
import { useGlobalShortcuts } from "./hooks/useGlobalShortcuts";
import { parseSession, type Session } from "./lib/session";
import { tableKeyForHeaders } from "./lib/tableKey";

const native = vi.hoisted(() => ({
  openDialog: vi.fn(),
  loadFile: vi.fn(),
  pathKind: vi.fn(),
  takeOpenedFiles: vi.fn(),
  onFilesOpened: vi.fn(),
  WebviewWindow: vi.fn(),
  getAllWebviewWindows: vi.fn(),
  setTitle: vi.fn(),
  windowLabel: "main",
  closeRequested: null as null | (() => Promise<void>),
  /** The state file, as it is "on disk". */
  disk: null as string | null,
  files: [
    { name: "readme.md", path: "/notes/project/readme.md" },
    { name: "other.md", path: "/notes/project/other.md" },
    { name: "table.md", path: "/notes/project/table.md" },
  ],
  emptyFiles: [],
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: native.openDialog }));
vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(),
  openPath: vi.fn(),
  revealItemInDir: vi.fn(),
}));
vi.mock("@tauri-apps/api/menu", () => ({ Menu: { new: vi.fn() } }));
vi.mock("@tauri-apps/api/path", () => ({
  basename: async (path: string) => path.slice(path.lastIndexOf("/") + 1),
}));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string) => `asset://localhost/${path}`,
}));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: native.WebviewWindow,
  getAllWebviewWindows: native.getAllWebviewWindows,
  getCurrentWebviewWindow: () => ({
    label: native.windowLabel,
    setTitle: native.setTitle,
    onCloseRequested: async (handler: () => Promise<void>) => {
      native.closeRequested = handler;
      return () => {};
    },
  }),
}));
vi.mock("./fs", () => ({
  loadFile: native.loadFile,
  writeFile: vi.fn(),
  pathKind: native.pathKind,
  readStateFile: async () => native.disk,
  writeStateFile: async (text: string) => {
    native.disk = text;
  },
}));
vi.mock("./lib/openedFiles", () => ({
  takeOpenedFiles: native.takeOpenedFiles,
  onFilesOpened: native.onFilesOpened,
}));
vi.mock("./hooks/useFolderFiles", () => ({
  useFolderFiles: (folder: string | null) => ({
    files: folder ? native.files : native.emptyFiles,
    error: null,
    refresh: vi.fn(),
  }),
}));
vi.mock("./hooks/useFileWatcher", () => ({ useFileWatcher: vi.fn() }));
vi.mock("./hooks/useDragDropFolder", () => ({ useDragDropFolder: vi.fn() }));
vi.mock("./hooks/useGlobalShortcuts", () => ({ useGlobalShortcuts: vi.fn() }));
vi.mock("./hooks/useZoom", () => ({ useZoom: () => 1 }));

const folder = "/notes/project";
const readmePath = `${folder}/readme.md`;
const otherPath = `${folder}/other.md`;
const tablePath = `${folder}/table.md`;
const TEXTS: Record<string, string> = {
  [readmePath]: "# Readme\n\n## Section\n\n[Other](other.md)\n",
  [otherPath]: "# Other file\n\n[Readme](readme.md)\n",
  [tablePath]: "# Table\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n",
  "/elsewhere/solo.md": "# Solo\n",
};

function seed(session: Partial<Session>) {
  native.disk = JSON.stringify({ version: 1, ...session });
}
const layout = (tabs: string[], active = 0) => ({
  panes: [{ tabs, active }],
  focused: 0,
  splitRatio: 0.5,
});

/** What is on disk once pending changes have been written. */
async function saved(): Promise<Session> {
  await act(async () => {
    window.dispatchEvent(new Event("blur"));
    await new Promise((done) => setTimeout(done, 0));
  });
  return parseSession(native.disk);
}

const shortcuts = () => vi.mocked(useGlobalShortcuts).mock.lastCall![0];
const drop = (paths: string[]) =>
  act(() => vi.mocked(useDragDropFolder).mock.lastCall![0](paths));
const startScreen = () => screen.findByRole("button", { name: "Open Folder…" });
const selectedTab = () =>
  screen
    .getAllByRole("tab")
    .find((t) => t.getAttribute("aria-selected") === "true")?.textContent;
const quickOpenOptions = () =>
  within(screen.getByRole("listbox"))
    .queryAllByRole("option")
    .map((o) => o.textContent);
// A tab shows its full path for an instant, until its name is resolved.
const tabName = (tab: HTMLElement) =>
  (tab.textContent ?? "").replace("✕", "").replace(/^.*\//, "");
const tabNames = () => screen.queryAllByRole("tab").map(tabName);

async function openFolderFromStart() {
  const view = render(<App />);
  fireEvent.click(await startScreen());
  await screen.findByRole("heading", { name: "Readme" });
  return view;
}

beforeEach(() => {
  vi.clearAllMocks();
  native.disk = null;
  native.windowLabel = "main";
  native.closeRequested = null;
  native.openDialog.mockReset().mockResolvedValue(folder);
  native.loadFile
    .mockReset()
    .mockImplementation(async (path: string): Promise<LoadedFile> => {
      if (!(path in TEXTS)) throw new Error("file not found");
      return { kind: "text", text: TEXTS[path] };
    });
  native.pathKind
    .mockReset()
    .mockImplementation(async (path: string) =>
      /\.[a-z0-9]+$/i.test(path) ? "file" : "dir"
    );
  native.takeOpenedFiles.mockReset().mockResolvedValue([]);
  native.onFilesOpened.mockReset().mockResolvedValue(() => {});
  native.getAllWebviewWindows
    .mockReset()
    .mockResolvedValue([{ label: "main" }]);
  native.WebviewWindow.mockReset();
  native.setTitle.mockReset().mockResolvedValue(undefined);
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(
    () => {}
  );
});

afterEach(async () => {
  // Write out anything still waiting, so that a save scheduled by one test
  // cannot land on the next test's disk.
  window.dispatchEvent(new Event("blur"));
  await new Promise((done) => setTimeout(done, 0));
  vi.restoreAllMocks();
});

describe("App session: remembering what was open", () => {
  it("starts empty the first time", async () => {
    render(<App />);
    await startScreen();
    expect(screen.queryByText("Recent folders")).toBeNull();
    expect(native.loadFile).not.toHaveBeenCalled();
  });

  it("saves the folder and its tabs as they change", async () => {
    await openFolderFromStart();
    fireEvent.click(screen.getByRole("link", { name: "Other" }));
    await screen.findByRole("heading", { name: "Other file" });

    const session = await saved();
    expect(session.windows).toEqual({ main: { folder } });
    expect(session.folders[folder].layout).toEqual(
      layout([readmePath, otherPath], 1)
    );
    expect(session.recentFolders).toEqual([folder]);
  });

  it("reopens the folder with the same tabs and the same one in front", async () => {
    seed({
      windows: { main: { folder } },
      folders: {
        [folder]: { layout: layout([otherPath, readmePath], 0), usedAt: 1 },
      },
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Other file" });
    expect(tabNames()).toEqual(["other.md", "readme.md"]);
    expect(selectedTab()).toContain("other.md");
    expect(native.openDialog).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "project" })).toBeTruthy();
  });

  it("brings back both panes of a split", async () => {
    seed({
      windows: { main: { folder } },
      folders: {
        [folder]: {
          usedAt: 1,
          layout: {
            panes: [
              { tabs: [readmePath], active: 0 },
              { tabs: [otherPath, tablePath], active: 1 },
            ],
            focused: 1,
            splitRatio: 0.3,
          },
        },
      },
    });
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: "Table" });
    const panes = container.querySelectorAll(".pane");
    expect(panes).toHaveLength(2);
    expect(panes[1].classList.contains("focused")).toBe(true);
    expect(
      within(panes[0] as HTMLElement)
        .getAllByRole("tab")
        .map(tabName)
    ).toEqual(["readme.md"]);
    expect((await saved()).folders[folder].layout.splitRatio).toBe(0.3);
  });

  it("skips files that are gone and forgets what it knew about them", async () => {
    const gone = `${folder}/deleted.md`;
    seed({
      windows: { main: { folder } },
      folders: {
        [folder]: { layout: layout([gone, otherPath], 0), usedAt: 1 },
      },
      files: { [gone]: { usedAt: 1, position: { block: 3, frac: 0 } } },
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Other file" });
    expect(tabNames()).toEqual(["other.md"]);
    const session = await saved();
    expect(session.files[gone]).toBeUndefined();
    expect(session.folders[folder].layout.panes[0].tabs).toEqual([otherPath]);
  });

  it("shows the start screen when the folder no longer exists", async () => {
    seed({ windows: { main: { folder: "/unplugged/drive" } } });
    native.pathKind.mockResolvedValue(null);
    render(<App />);
    await startScreen();
    expect(native.loadFile).not.toHaveBeenCalled();
  });

  it("opens a folder's default file when it has no saved tabs", async () => {
    seed({ windows: { main: { folder } } });
    render(<App />);
    await screen.findByRole("heading", { name: "Readme" });
  });

  it("remembers each folder's tabs separately", async () => {
    seed({
      folders: {
        [folder]: { layout: layout([otherPath]), usedAt: 1 },
      },
      recentFolders: [folder],
    });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /project/ }));
    await screen.findByRole("heading", { name: "Other file" });
    expect(tabNames()).toEqual(["other.md"]);
  });

  it("restores the sidebar and outline choices", async () => {
    seed({
      windows: { main: { folder } },
      prefs: { sidebarCollapsed: true, outline: true },
    });
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: "Readme" });
    expect(container.querySelector(".sidebar")).toBeNull();
    const outline = await screen.findByRole("navigation", { name: "Outline" });
    expect(
      within(outline)
        .getAllByRole("button")
        .map((b) => b.textContent)
    ).toEqual(["Readme", "Section"]);
  });

  it("leaves the outline out of a pane too narrow for it", async () => {
    seed({ windows: { main: { folder } }, prefs: { outline: true } });
    const width = vi
      .spyOn(HTMLElement.prototype, "clientWidth", "get")
      .mockReturnValue(420);
    render(<App />);
    await screen.findByRole("heading", { name: "Readme" });
    expect(screen.queryByRole("navigation", { name: "Outline" })).toBeNull();
    // Still switched on, for when there is room again.
    expect((await saved()).prefs.outline).toBe(true);
    width.mockRestore();
  });

  it("saves the outline choice", async () => {
    await openFolderFromStart();
    expect(screen.queryByRole("navigation", { name: "Outline" })).toBeNull();
    act(() => shortcuts().onToggleOutline());
    await screen.findByRole("navigation", { name: "Outline" });
    expect((await saved()).prefs.outline).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Outline" }));
    expect(screen.queryByRole("navigation", { name: "Outline" })).toBeNull();
    expect((await saved()).prefs.outline).toBe(false);
  });

  it("restores and saves how a table is shown", async () => {
    const key = tableKeyForHeaders(["a", "b"]);
    seed({
      windows: { main: { folder } },
      folders: { [folder]: { layout: layout([tablePath]), usedAt: 1 } },
      files: {
        [tablePath]: { usedAt: 1, tables: { [key]: { nowrap: true } } },
      },
    });
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: "Table" });
    expect(container.querySelector(".table-wrap table.nowrap")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "One line per row" }));
    await waitFor(() =>
      expect(container.querySelector(".table-wrap table.nowrap")).toBeNull()
    );
    // Nothing left to remember about the file, so its entry goes.
    expect((await saved()).files[tablePath]).toBeUndefined();

    fireEvent.click(screen.getByRole("button", { name: "One line per row" }));
    await waitFor(async () =>
      expect((await saved()).files[tablePath]?.tables).toEqual({
        [key]: { nowrap: true },
      })
    );
  });
});

describe("App session: recent folders", () => {
  it("lists them on the start screen and opens one on click", async () => {
    seed({ recentFolders: [folder, "/work/reports"] });
    render(<App />);
    await startScreen();
    expect(screen.getByText("Recent folders")).toBeTruthy();
    expect(screen.getByRole("button", { name: /reports/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /project/ }));
    await screen.findByRole("heading", { name: "Readme" });
    expect(native.openDialog).not.toHaveBeenCalled();
  });

  it("moves a reopened folder to the front", async () => {
    seed({ recentFolders: ["/work/reports", folder] });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /project/ }));
    await screen.findByRole("heading", { name: "Readme" });
    expect((await saved()).recentFolders).toEqual([folder, "/work/reports"]);
  });

  it("comes back to the start screen, with the folder listed, on Close", async () => {
    await openFolderFromStart();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await startScreen();
    expect(screen.getByRole("button", { name: /project/ })).toBeTruthy();
    // Nothing to reopen next time.
    expect((await saved()).windows).toEqual({});
  });
});

describe("App single files", () => {
  it("opens a picked file without a folder", async () => {
    render(<App />);
    native.openDialog.mockResolvedValue([otherPath]);
    fireEvent.click(await screen.findByRole("button", { name: "Open File…" }));
    await screen.findByRole("heading", { name: "Other file" });
    expect(native.openDialog).toHaveBeenCalledWith({
      directory: false,
      multiple: true,
    });
    expect(document.querySelector(".sidebar")).toBeNull();
    await waitFor(() =>
      expect(native.setTitle).toHaveBeenLastCalledWith("other.md — wyde")
    );
    expect((await saved()).windows).toEqual({
      main: { folder: null, layout: layout([otherPath]) },
    });
  });

  it("opens several picked files as tabs", async () => {
    render(<App />);
    native.openDialog.mockResolvedValue([otherPath, tablePath]);
    fireEvent.click(await screen.findByRole("button", { name: "Open File…" }));
    await screen.findByRole("heading", { name: "Table" });
    expect(tabNames()).toEqual(["other.md", "table.md"]);
  });

  it("reopens loose files next time", async () => {
    seed({
      windows: {
        main: { folder: null, layout: layout([otherPath, tablePath], 1) },
      },
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Table" });
    expect(tabNames()).toEqual(["other.md", "table.md"]);
    expect(selectedTab()).toContain("table.md");
    expect(document.querySelector(".sidebar")).toBeNull();
  });

  it("can show the file's folder, keeping the file open", async () => {
    seed({ windows: { main: { folder: null, layout: layout([otherPath]) } } });
    render(<App />);
    await screen.findByRole("heading", { name: "Other file" });
    fireEvent.click(screen.getByRole("button", { name: "project" }));
    await waitFor(() =>
      expect(document.querySelector(".sidebar")).not.toBeNull()
    );
    expect(tabNames()).toEqual(["other.md"]);
    expect(screen.getByRole("heading", { name: "Other file" })).toBeTruthy();
    expect((await saved()).windows).toEqual({ main: { folder } });
  });

  it("follows a link from a loose file to its neighbour", async () => {
    seed({ windows: { main: { folder: null, layout: layout([otherPath]) } } });
    render(<App />);
    fireEvent.click(await screen.findByRole("link", { name: "Readme" }));
    await screen.findByRole("heading", { name: "Readme" });
    expect(tabNames()).toEqual(["other.md", "readme.md"]);
  });

  it("opens files the system hands over at launch", async () => {
    native.takeOpenedFiles.mockResolvedValueOnce(["/elsewhere/solo.md"]);
    render(<App />);
    await screen.findByRole("heading", { name: "Solo" });
    expect(tabNames()).toEqual(["solo.md"]);
  });

  it("opens files the system hands over later, beside what is open", async () => {
    let announce = () => {};
    native.onFilesOpened.mockImplementation(async (handler: () => void) => {
      announce = handler;
      return () => {};
    });
    await openFolderFromStart();
    native.takeOpenedFiles.mockResolvedValueOnce(["/elsewhere/solo.md"]);
    act(() => announce());
    await screen.findByRole("heading", { name: "Solo" });
    expect(tabNames()).toEqual(["readme.md", "solo.md"]);
    // The folder stays.
    expect(document.querySelector(".sidebar")).not.toBeNull();
  });

  it("opens a dropped folder, and dropped files as tabs", async () => {
    render(<App />);
    await startScreen();
    drop([folder]);
    await screen.findByRole("heading", { name: "Readme" });
    drop([otherPath, "/elsewhere/solo.md"]);
    await screen.findByRole("heading", { name: "Solo" });
    expect(tabNames()).toEqual(["readme.md", "other.md", "solo.md"]);
  });

  it("opens a dropped file on the start screen", async () => {
    render(<App />);
    await startScreen();
    drop([otherPath]);
    await screen.findByRole("heading", { name: "Other file" });
    expect(document.querySelector(".sidebar")).toBeNull();
  });
});

describe("App back and forward", () => {
  const back = () =>
    screen.getByRole("button", { name: "Back" }) as HTMLButtonElement;
  const forward = () =>
    screen.getByRole("button", { name: "Forward" }) as HTMLButtonElement;

  it("retraces the files you came through", async () => {
    await openFolderFromStart();
    expect(back().disabled).toBe(true);
    expect(forward().disabled).toBe(true);

    fireEvent.click(screen.getByRole("link", { name: "Other" }));
    await screen.findByRole("heading", { name: "Other file" });
    expect(back().disabled).toBe(false);

    fireEvent.click(back());
    await waitFor(() => expect(selectedTab()).toContain("readme.md"));
    expect(back().disabled).toBe(true);
    expect(forward().disabled).toBe(false);

    fireEvent.click(forward());
    await waitFor(() => expect(selectedTab()).toContain("other.md"));
    expect(forward().disabled).toBe(true);
    expect(tabNames()).toEqual(["readme.md", "other.md"]);
  });

  it("works from the keyboard and the mouse's side buttons", async () => {
    await openFolderFromStart();
    fireEvent.click(screen.getByRole("link", { name: "Other" }));
    await screen.findByRole("heading", { name: "Other file" });

    act(() => shortcuts().onBack());
    await waitFor(() => expect(selectedTab()).toContain("readme.md"));
    act(() => shortcuts().onForward());
    await waitFor(() => expect(selectedTab()).toContain("other.md"));
    fireEvent.mouseUp(window, { button: 3 });
    await waitFor(() => expect(selectedTab()).toContain("readme.md"));
    fireEvent.mouseUp(window, { button: 4 });
    await waitFor(() => expect(selectedTab()).toContain("other.md"));
  });

  it("drops the way forward when you go somewhere new", async () => {
    await openFolderFromStart();
    fireEvent.click(screen.getByRole("link", { name: "Other" }));
    await screen.findByRole("heading", { name: "Other file" });
    fireEvent.click(back());
    await waitFor(() => expect(forward().disabled).toBe(false));

    fireEvent.click(screen.getByRole("button", { name: "table.md" }));
    await screen.findByRole("heading", { name: "Table" });
    expect(forward().disabled).toBe(true);
    fireEvent.click(back());
    await waitFor(() => expect(selectedTab()).toContain("readme.md"));
  });

  it("remembers switching tabs", async () => {
    await openFolderFromStart();
    fireEvent.click(screen.getByRole("button", { name: "other.md" }));
    await screen.findByRole("heading", { name: "Other file" });
    fireEvent.click(screen.getByRole("tab", { name: /readme\.md/ }));
    await waitFor(() => expect(selectedTab()).toContain("readme.md"));
    fireEvent.click(back());
    await waitFor(() => expect(selectedTab()).toContain("other.md"));
  });

  it("reopens a closed tab when going forward to it", async () => {
    await openFolderFromStart();
    fireEvent.click(screen.getByRole("link", { name: "Other" }));
    await screen.findByRole("heading", { name: "Other file" });
    fireEvent.click(back());
    await waitFor(() => expect(selectedTab()).toContain("readme.md"));
    fireEvent.click(screen.getByRole("button", { name: "Close other.md" }));
    await waitFor(() => expect(tabNames()).toEqual(["readme.md"]));

    fireEvent.click(forward());
    await screen.findByRole("heading", { name: "Other file" });
    expect(tabNames()).toEqual(["readme.md", "other.md"]);
  });
});

describe("App quick open", () => {
  it("opens a file by a few letters of its name", async () => {
    await openFolderFromStart();
    act(() => shortcuts().onQuickOpen());
    const input = screen.getByRole("textbox", { name: "Quick open" });
    expect(quickOpenOptions()).toEqual(["readme.md", "other.md", "table.md"]);
    fireEvent.change(input, { target: { value: "oth" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByRole("heading", { name: "Other file" });
    expect(screen.queryByRole("textbox", { name: "Quick open" })).toBeNull();
    expect(selectedTab()).toContain("other.md");
  });

  it("closes without opening anything on Esc", async () => {
    await openFolderFromStart();
    act(() => shortcuts().onQuickOpen());
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Quick open" }), {
      key: "Escape",
    });
    expect(screen.queryByRole("dialog", { name: "Quick open" })).toBeNull();
    expect(tabNames()).toEqual(["readme.md"]);
  });

  it("offers recent folders, but not the one already open", async () => {
    seed({
      windows: { main: { folder } },
      recentFolders: [folder, "/work/reports"],
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Readme" });
    act(() => shortcuts().onQuickOpen());
    const input = screen.getByRole("textbox", { name: "Quick open" });
    fireEvent.change(input, { target: { value: "reports" } });
    expect(quickOpenOptions()).toEqual(["/work/reportsfolder"]);
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByRole("button", { name: "reports" });
    expect((await saved()).windows).toEqual({
      main: { folder: "/work/reports" },
    });

    act(() => shortcuts().onQuickOpen());
    expect(quickOpenOptions()).not.toContain("/work/reportsfolder");
  });

  it("works on the start screen, for recent folders", async () => {
    seed({ recentFolders: [folder] });
    render(<App />);
    await startScreen();
    act(() => shortcuts().onQuickOpen());
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Quick open" }), {
      key: "Enter",
    });
    await screen.findByRole("heading", { name: "Readme" });
  });
});

describe("App session: several windows", () => {
  const twoWindows = {
    main: { folder },
    "wyde-old1": { folder: "/work/reports" },
  };

  it("reopens the other windows on a fresh launch, under new names", async () => {
    seed({ windows: twoWindows });
    const diskWhenOpened: Session[] = [];
    native.WebviewWindow.mockImplementation(function () {
      diskWhenOpened.push(parseSession(native.disk));
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Readme" });

    expect(native.WebviewWindow).toHaveBeenCalledTimes(1);
    const label = native.WebviewWindow.mock.calls[0][0] as string;
    expect(label).toMatch(/^wyde-/);
    expect(label).not.toBe("wyde-old1");
    // Its entry was already on disk for it to find.
    expect(diskWhenOpened[0].windows).toEqual({
      main: { folder },
      [label]: { folder: "/work/reports" },
    });
  });

  it("takes over a saved window when 'main' had nothing", async () => {
    seed({ windows: { "wyde-old1": { folder } } });
    render(<App />);
    await screen.findByRole("heading", { name: "Readme" });
    expect(native.WebviewWindow).not.toHaveBeenCalled();
    expect((await saved()).windows).toEqual({ main: { folder } });
  });

  it("does not reopen anything when other windows are already up", async () => {
    seed({ windows: twoWindows });
    native.getAllWebviewWindows.mockResolvedValue([
      { label: "main" },
      { label: "wyde-old1" },
    ]);
    render(<App />);
    await screen.findByRole("heading", { name: "Readme" });
    expect(native.WebviewWindow).not.toHaveBeenCalled();
    expect((await saved()).windows["wyde-old1"]).toEqual({
      folder: "/work/reports",
    });
  });

  it("gives a reopened window its own entry", async () => {
    native.windowLabel = "wyde-new1";
    seed({
      windows: {
        main: { folder: "/work/reports" },
        "wyde-new1": { folder: null, layout: layout([otherPath]) },
      },
    });
    native.getAllWebviewWindows.mockResolvedValue([
      { label: "main" },
      { label: "wyde-new1" },
    ]);
    render(<App />);
    await screen.findByRole("heading", { name: "Other file" });
    expect(native.WebviewWindow).not.toHaveBeenCalled();
    expect((await saved()).windows.main).toEqual({ folder: "/work/reports" });
  });

  it("starts a brand-new window empty", async () => {
    native.windowLabel = "wyde-new2";
    seed({ windows: { main: { folder } }, recentFolders: [folder] });
    native.getAllWebviewWindows.mockResolvedValue([
      { label: "main" },
      { label: "wyde-new2" },
    ]);
    render(<App />);
    await startScreen();
    expect(screen.getByRole("button", { name: /project/ })).toBeTruthy();
  });

  it("opens a new window from the top bar", async () => {
    render(<App />);
    await startScreen();
    fireEvent.click(screen.getByRole("button", { name: "New Window" }));
    expect(native.WebviewWindow).toHaveBeenCalledTimes(1);
    expect(native.WebviewWindow.mock.calls[0][0]).toMatch(/^wyde-/);
  });

  it("forgets a window closed while others stay open", async () => {
    native.windowLabel = "wyde-new1";
    seed({ windows: { main: { folder: "/work/reports" } } });
    native.getAllWebviewWindows.mockResolvedValue([
      { label: "main" },
      { label: "wyde-new1" },
    ]);
    render(<App />);
    fireEvent.click(await startScreen());
    await screen.findByRole("heading", { name: "Readme" });
    expect((await saved()).windows["wyde-new1"]).toEqual({ folder });

    await act(async () => {
      await native.closeRequested!();
    });
    expect(parseSession(native.disk).windows).toEqual({
      main: { folder: "/work/reports" },
    });
  });

  it("keeps the last window's entry, saved, when it closes", async () => {
    await openFolderFromStart();
    await act(async () => {
      await native.closeRequested!();
    });
    expect(parseSession(native.disk).windows).toEqual({ main: { folder } });
  });
});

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

const native = vi.hoisted(() => ({
  openDialog: vi.fn(),
  openUrl: vi.fn(),
  openPath: vi.fn(),
  revealItemInDir: vi.fn(),
  newMenu: vi.fn(),
  menuPopup: vi.fn(),
  menuClose: vi.fn(),
  loadFile: vi.fn(),
  writeFile: vi.fn(),
  pathKind: vi.fn(),
  readStateFile: vi.fn(),
  writeStateFile: vi.fn(),
  takeOpenedFiles: vi.fn(),
  onFilesOpened: vi.fn(),
  WebviewWindow: vi.fn(),
  getAllWebviewWindows: vi.fn(),
  windowLabel: "main",
  files: [
    { name: "readme.md", path: "/notes/project/readme.md" },
    { name: "other.md", path: "/notes/project/other.md" },
  ],
  emptyFiles: [],
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: native.openDialog }));
vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: native.openUrl,
  openPath: native.openPath,
  revealItemInDir: native.revealItemInDir,
}));
vi.mock("@tauri-apps/api/menu", () => ({
  Menu: { new: native.newMenu },
}));
vi.mock("@tauri-apps/api/path", () => ({
  basename: async (path: string) => path.slice(path.lastIndexOf("/") + 1),
}));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string) =>
    `asset://localhost/${encodeURIComponent(path)}`,
}));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: native.WebviewWindow,
  getAllWebviewWindows: native.getAllWebviewWindows,
  getCurrentWebviewWindow: () => ({
    label: native.windowLabel,
    setTitle: async () => {},
    onCloseRequested: async () => () => {},
  }),
}));
vi.mock("./fs", () => ({
  loadFile: native.loadFile,
  writeFile: native.writeFile,
  pathKind: native.pathKind,
  readStateFile: native.readStateFile,
  writeStateFile: native.writeStateFile,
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

const readmePath = "/notes/project/readme.md";
const designPath = "/notes/project/design/multi-recharge-conversion.md";
const otherPath = "/notes/project/other.md";
const readme =
  "# Readme\n\n[Design](design/multi-recharge-conversion.md#details)\n\n[Other](other.md)\n\n[Image](assets/screen%20shot.png)\n\n[Missing](missing.md)";
const design = "# Specification\n\n## Details\n\nDesign details.";
const other =
  "# Other file\n\n[Design](design/multi-recharge-conversion.md#details)";

function loaded(path: string): LoadedFile {
  if (path.endsWith(".png")) return { kind: "image" };
  const text =
    path === readmePath ? readme : path === designPath ? design : other;
  return { kind: "text", text };
}

function deferredFile() {
  let resolve!: (value: LoadedFile) => void;
  const promise = new Promise<LoadedFile>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function openApp() {
  const result = render(<App />);
  // The start screen appears once the saved session has been read.
  fireEvent.click(
    await screen.findByRole("button", { name: "Open Folder\u2026" })
  );
  await screen.findByRole("heading", { name: "Readme" });
  return result;
}

function splitTab(container: HTMLElement, name: RegExp) {
  const tab = screen.getByRole("tab", { name });
  vi.spyOn(document, "elementFromPoint").mockImplementation(() =>
    container.querySelector('[data-drop-zone="right"]')
  );
  fireEvent.mouseDown(tab, { button: 0, clientX: 0, clientY: 0 });
  fireEvent.mouseMove(window, { clientX: 100, clientY: 100 });
  expect(container.querySelector('[data-drop-zone="right"]')).not.toBeNull();
  fireEvent.mouseUp(window, { clientX: 100, clientY: 100 });
  // The real click after a drag is deliberately ignored by App.
  fireEvent.click(screen.getByRole("tab", { name }));
  expect(container.querySelectorAll(".pane")).toHaveLength(2);
}

beforeEach(() => {
  vi.clearAllMocks();
  native.openDialog.mockResolvedValue("/notes/project");
  native.openUrl.mockResolvedValue(undefined);
  native.openPath.mockReset().mockResolvedValue(undefined);
  native.revealItemInDir.mockReset().mockResolvedValue(undefined);
  native.newMenu.mockReset().mockResolvedValue({
    popup: native.menuPopup,
    close: native.menuClose,
  });
  native.menuPopup.mockReset().mockResolvedValue(undefined);
  native.menuClose.mockReset().mockResolvedValue(undefined);
  native.loadFile.mockReset().mockImplementation(async (path: string) => {
    if (path.endsWith("missing.md")) throw new Error("file not found");
    return loaded(path);
  });
  native.windowLabel = "main";
  native.readStateFile.mockReset().mockResolvedValue(null);
  native.writeStateFile.mockReset().mockResolvedValue(undefined);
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
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(
    () => {}
  );
});

afterEach(() => vi.restoreAllMocks());

describe("App sidebar context menu", () => {
  it("reveals the right-clicked file in Finder while preserving the active tab", async () => {
    await openApp();
    const loads = native.loadFile.mock.calls.length;
    fireEvent.contextMenu(screen.getByRole("button", { name: "other.md" }));
    await waitFor(() => expect(native.menuPopup).toHaveBeenCalledOnce());
    expect(native.revealItemInDir).not.toHaveBeenCalled();
    const item = native.newMenu.mock.calls[0][0].items[0];
    expect(item.text).toBe("Reveal in Finder");
    await act(async () => {
      item.action();
    });
    expect(native.revealItemInDir).toHaveBeenCalledWith(otherPath);
    expect(screen.getByRole("heading", { name: "Readme" })).toBeVisible();
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(native.loadFile).toHaveBeenCalledTimes(loads);
    expect(native.openUrl).not.toHaveBeenCalled();
    expect(native.openPath).not.toHaveBeenCalled();
  });

  it("opens the right-clicked file with the default app without changing the tab", async () => {
    await openApp();
    const loads = native.loadFile.mock.calls.length;
    fireEvent.contextMenu(screen.getByRole("button", { name: "other.md" }));
    await waitFor(() => expect(native.menuPopup).toHaveBeenCalledOnce());
    expect(native.openPath).not.toHaveBeenCalled();
    const item = native.newMenu.mock.calls[0][0].items[1];
    expect(item.text).toBe("Open with Default App");
    await act(async () => {
      item.action();
    });
    expect(native.openPath.mock.calls).toEqual([[otherPath]]);
    expect(native.revealItemInDir).not.toHaveBeenCalled();
    expect(native.openUrl).not.toHaveBeenCalled();
    expect(native.loadFile).toHaveBeenCalledTimes(loads);
    expect(native.writeFile).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Readme" })).toBeVisible();
    expect(screen.getAllByRole("tab")).toHaveLength(1);
  });

  it("shows default-app opening errors without disturbing the document", async () => {
    await openApp();
    native.openPath.mockRejectedValue(new Error("no default app"));
    fireEvent.contextMenu(screen.getByRole("button", { name: "other.md" }));
    await waitFor(() => expect(native.menuPopup).toHaveBeenCalledOnce());
    await act(async () => {
      native.newMenu.mock.calls[0][0].items[1].action();
    });
    expect(screen.getByText("open: no default app")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Readme" })).toBeVisible();
  });

  it("shows Finder errors without disturbing the document", async () => {
    await openApp();
    native.revealItemInDir.mockRejectedValue(new Error("file not found"));
    fireEvent.contextMenu(screen.getByRole("button", { name: "other.md" }));
    await waitFor(() => expect(native.menuPopup).toHaveBeenCalledOnce());
    await act(async () => {
      native.newMenu.mock.calls[0][0].items[0].action();
    });
    expect(screen.getByText("reveal: file not found")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Readme" })).toBeVisible();
  });

  it("shows native menu errors rather than silently failing", async () => {
    await openApp();
    native.newMenu.mockRejectedValue(new Error("permission denied"));
    fireEvent.contextMenu(screen.getByRole("button", { name: "other.md" }));
    await screen.findByText("menu: permission denied");
    expect(native.revealItemInDir).not.toHaveBeenCalled();
  });
});

describe("App local document navigation", () => {
  it("loads the actual local path and activates its tab", async () => {
    await openApp();
    fireEvent.click(screen.getByRole("link", { name: "Design" }));
    await waitFor(() => {
      const heading = screen.getByRole("heading", { name: "Specification" });
      expect(heading.closest(".content")).toHaveAttribute(
        "data-path",
        designPath
      );
    });
    expect(native.loadFile).toHaveBeenCalledWith(designPath);
    expect(
      screen.getByRole("tab", { name: /multi-recharge-conversion\.md/ })
    ).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByRole("heading", { name: "Details" }).scrollIntoView
    ).toHaveBeenCalled();
    expect(native.openUrl).not.toHaveBeenCalled();
    expect(native.writeFile).not.toHaveBeenCalled();
  });

  it("reuses open tabs without reloading and scrolls repeated section requests", async () => {
    await openApp();
    fireEvent.click(screen.getByRole("link", { name: "Design" }));
    await screen.findByRole("heading", { name: "Specification" });
    const loads = native.loadFile.mock.calls.length;
    const scrolls = vi.mocked(HTMLElement.prototype.scrollIntoView).mock.calls
      .length;
    fireEvent.click(screen.getByRole("tab", { name: /readme\.md/ }));
    fireEvent.click(screen.getByRole("link", { name: "Design" }));
    expect(
      screen.getByRole("heading", { name: "Specification" })
    ).toBeVisible();
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(native.loadFile).toHaveBeenCalledTimes(loads);
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledTimes(
      scrolls + 1
    );
  });

  it("shows a missing-file error without leaving the current document", async () => {
    await openApp();
    fireEvent.click(screen.getByRole("link", { name: "Missing" }));
    await screen.findByText("load: file not found");
    expect(screen.getByRole("heading", { name: "Readme" })).toBeVisible();
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(native.openUrl).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", { name: "Other" }));
    await screen.findByRole("heading", { name: "Other file" });
    expect(screen.queryByText("load: file not found")).not.toBeInTheDocument();
  });

  it("opens image links using the image preview", async () => {
    await openApp();
    fireEvent.click(screen.getByRole("link", { name: "Image" }));
    const image = await screen.findByRole("img", { name: "screen shot.png" });
    expect(native.loadFile).toHaveBeenCalledWith(
      "/notes/project/assets/screen shot.png"
    );
    expect(image).toHaveAttribute(
      "src",
      "asset://localhost/%2Fnotes%2Fproject%2Fassets%2Fscreen%20shot.png?wyde_revision=0"
    );
  });

  it("does not lose concurrent file loads or duplicate a linked path", async () => {
    await openApp();
    const pending = deferredFile();
    native.loadFile.mockImplementation(() => pending.promise);
    fireEvent.click(screen.getByRole("link", { name: "Other" }));
    fireEvent.click(screen.getByRole("link", { name: "Design" }));
    fireEvent.click(screen.getByRole("link", { name: "Design" }));
    await act(async () => {
      pending.resolve({ kind: "text", text: "# Loaded" });
    });
    expect(native.loadFile).toHaveBeenCalledWith(otherPath);
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(
      screen.getAllByRole("tab", { name: /multi-recharge-conversion\.md/ })
    ).toHaveLength(1);
  });

  it("ignores an in-flight link load after closing the folder", async () => {
    await openApp();
    const pending = deferredFile();
    native.loadFile.mockImplementation(() => pending.promise);
    fireEvent.click(screen.getByRole("link", { name: "Design" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await act(async () => {
      pending.resolve(loaded(designPath));
    });
    expect(
      screen.getByRole("heading", { name: "Drag a folder or file here" })
    ).toBeVisible();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByText(/load:/)).not.toBeInTheDocument();
  });

  it("opens a keyboard-activated link in its originating pane despite focus changes", async () => {
    const { container } = await openApp();
    fireEvent.click(screen.getByRole("button", { name: "other.md" }));
    await screen.findByRole("heading", { name: "Other file" });
    splitTab(container, /readme\.md/);
    const originPane = screen
      .getByRole("heading", { name: "Readme" })
      .closest<HTMLElement>(".pane")!;
    const otherPane = screen
      .getByRole("heading", { name: "Other file" })
      .closest<HTMLElement>(".pane")!;
    fireEvent.click(within(otherPane).getByRole("tab"));
    expect(otherPane).toHaveClass("focused");
    const pending = deferredFile();
    native.loadFile.mockImplementation(() => pending.promise);
    fireEvent.click(within(originPane).getByRole("link", { name: "Design" }), {
      detail: 0,
    });
    fireEvent.click(within(otherPane).getByRole("tab"));
    await act(async () => {
      pending.resolve(loaded(designPath));
    });
    expect(
      within(originPane).getByRole("heading", { name: "Specification" })
    ).toBeVisible();
    expect(originPane).toHaveClass("focused");
    expect(
      within(otherPane).getByRole("heading", { name: "Other file" })
    ).toBeVisible();
  });

  it("activates a linked tab in the other pane rather than duplicating it", async () => {
    const { container } = await openApp();
    fireEvent.click(screen.getByRole("link", { name: "Design" }));
    await screen.findByRole("heading", { name: "Specification" });
    splitTab(container, /multi-recharge-conversion\.md/);
    const readmePane = screen
      .getByRole("heading", { name: "Readme" })
      .closest<HTMLElement>(".pane")!;
    const designPane = screen
      .getByRole("heading", { name: "Specification" })
      .closest<HTMLElement>(".pane")!;
    const loads = native.loadFile.mock.calls.length;
    fireEvent.click(within(readmePane).getByRole("tab"));
    fireEvent.click(within(readmePane).getByRole("link", { name: "Design" }));
    expect(designPane).toHaveClass("focused");
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(native.loadFile).toHaveBeenCalledTimes(loads);
  });
});

describe("App saving edits", () => {
  async function editHeading(next: string) {
    fireEvent.doubleClick(screen.getByRole("heading", { name: "Readme" }));
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: next } });
    fireEvent.blur(input);
  }

  it("writes the edit when the file is unchanged on disk", async () => {
    await openApp();
    await editHeading("# Renamed");
    await waitFor(() => expect(native.writeFile).toHaveBeenCalledOnce());
    expect(native.writeFile).toHaveBeenCalledWith(
      readmePath,
      readme.replace("# Readme", "# Renamed")
    );
    expect(
      await screen.findByRole("heading", { name: "Renamed" })
    ).toBeInTheDocument();
  });

  it("keeps a change another tool made elsewhere in the file", async () => {
    await openApp();
    const onDisk = `${readme}\n\nAppended by an agent.`;
    native.loadFile.mockImplementation(async (path: string) =>
      path === readmePath ? { kind: "text", text: onDisk } : loaded(path)
    );
    await editHeading("# Renamed");
    await waitFor(() => expect(native.writeFile).toHaveBeenCalledOnce());
    expect(native.writeFile).toHaveBeenCalledWith(
      readmePath,
      onDisk.replace("# Readme", "# Renamed")
    );
    expect(
      await screen.findByText("Appended by an agent.")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Renamed" })
    ).toBeInTheDocument();
  });

  it("refuses to overwrite a change made to the same text, and says so", async () => {
    await openApp();
    const onDisk = readme.replace("# Readme", "# Rewritten elsewhere");
    native.loadFile.mockImplementation(async (path: string) =>
      path === readmePath ? { kind: "text", text: onDisk } : loaded(path)
    );
    await editHeading("# Renamed");
    expect(
      await screen.findByText(/changed on disk where you were editing/)
    ).toBeInTheDocument();
    expect(native.writeFile).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: "Rewritten elsewhere" })
    ).toBeInTheDocument();
  });

  it("checks a second quick edit against the result of the first", async () => {
    await openApp();
    let disk = readme;
    native.loadFile.mockImplementation(async (path: string) =>
      path === readmePath ? { kind: "text", text: disk } : loaded(path)
    );
    let finishFirstWrite!: () => void;
    native.writeFile
      .mockImplementationOnce(
        (_path: string, text: string) =>
          new Promise<void>((done) => {
            finishFirstWrite = () => {
              disk = text;
              done();
            };
          })
      )
      .mockImplementation(async (_path: string, text: string) => {
        disk = text;
      });

    await editHeading("# First");
    await waitFor(() => expect(native.writeFile).toHaveBeenCalledOnce());
    // Second edit lands while the first write is still in flight.
    fireEvent.doubleClick(screen.getByText("Other").closest("p")!);
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "[Second](other.md)" } });
    fireEvent.blur(input);
    await act(async () => finishFirstWrite());
    await waitFor(() => expect(native.writeFile).toHaveBeenCalledTimes(2));
    expect(disk).toBe(
      readme
        .replace("# Readme", "# First")
        .replace("[Other](other.md)", "[Second](other.md)")
    );
  });
});

describe("App theme picker", () => {
  afterEach(() => {
    localStorage.clear();
    fireEvent.change(screen.getByRole("combobox", { name: "Theme" }), {
      target: { value: "system" },
    });
  });

  it("is available before a folder is open and applies the choice at once", () => {
    render(<App />);
    const picker = screen.getByRole("combobox", { name: "Theme" });
    expect(picker).toHaveValue("system");
    fireEvent.change(picker, { target: { value: "dark" } });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(picker).toHaveValue("dark");
    expect(localStorage.getItem("wyde.theme")).toBe("dark");
    fireEvent.change(picker, { target: { value: "light" } });
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});

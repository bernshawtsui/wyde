import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { openPath, openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { basename } from "@tauri-apps/api/path";
import {
  WebviewWindow,
  getAllWebviewWindows,
  getCurrentWebviewWindow,
} from "@tauri-apps/api/webviewWindow";
import { Sidebar } from "./Sidebar";
import { Pane } from "./Pane";
import { QuickOpen, type QuickOpenItem } from "./QuickOpen";
import { type Tab } from "./TabContent";
import { loadFile, pathKind, writeFile, type LoadedFile } from "./fs";
import { fileKindForPath, type TabKind } from "./lib/fileType";
import { useDragDropFolder } from "./hooks/useDragDropFolder";
import { useFolderFiles } from "./hooks/useFolderFiles";
import { useGlobalShortcuts } from "./hooks/useGlobalShortcuts";
import { useZoom } from "./hooks/useZoom";
import { errorMessage } from "./lib/error";
import { onFilesOpened, takeOpenedFiles } from "./lib/openedFiles";
import { readPosition } from "./lib/readingPosition";
import { rebaseEdit } from "./lib/rebaseEdit";
import type {
  FileState,
  Layout,
  ReadingPosition,
  SessionPatch,
  TableView,
  WindowState,
} from "./lib/session";
import { createSessionStore } from "./lib/sessionStore";
import {
  setThemePreference,
  toggleTheme,
  useThemePreference,
  type ThemePreference,
} from "./lib/theme";
import { showFileContextMenu } from "./lib/fileContextMenu";
import {
  DEFAULT_SPLIT_RATIO,
  type DropZone,
  type Pane as PaneState,
  activatePath,
  addTabToPane,
  allOpenPaths,
  closeTabInPane,
  cycleActiveTab,
  findPaneByPath,
  makePane,
  movePaneTab,
} from "./lib/panes";

const SPLIT_MIN = 0.2;
const SPLIT_MAX = 0.8;
const DRAG_THRESHOLD_PX = 5;
/** Back/forward steps remembered per pane. */
const HISTORY_LIMIT = 100;
const TOP: ReadingPosition = { block: 0, frac: 0 };

/** Somewhere the reader was: a file and how far down it. */
interface Place {
  path: string;
  position?: ReadingPosition;
}

/** POSIX-only path math — intentional, since this app targets macOS. */
function dirname(path: string): string {
  const i = path.lastIndexOf("/");
  return i <= 0 ? "/" : path.slice(0, i);
}

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1) || path;
}

function windowLabel(): string {
  try {
    return getCurrentWebviewWindow().label || "main";
  } catch {
    return "main";
  }
}

function newWindowLabel(): string {
  return `wyde-${crypto.randomUUID().slice(0, 8)}`;
}

function createWindow(label: string): void {
  new WebviewWindow(label, {
    url: "/",
    title: "wyde",
    width: 1200,
    height: 800,
    dragDropEnabled: true,
  });
}

/** The saved shape of what's open: paths only, never contents. */
function layoutOf(
  panes: PaneState[],
  focusedPaneId: string,
  splitRatio: number
): Layout {
  return {
    panes: panes.map((p) => ({
      tabs: p.tabs.map((t) => t.path),
      active: p.activeIndex,
    })),
    focused: Math.max(
      0,
      panes.findIndex((p) => p.id === focusedPaneId)
    ),
    splitRatio,
  };
}

function hasTabs(layout: Layout | undefined): boolean {
  return layout?.panes.some((p) => p.tabs.length > 0) ?? false;
}

/** Where the tab showing `path` is scrolled to, read from the page. */
function positionOnScreen(path: string): ReadingPosition | undefined {
  for (const el of document.querySelectorAll<HTMLElement>(
    ".content[data-path]"
  )) {
    if (el.dataset.path === path) return readPosition(el) ?? undefined;
  }
  return undefined;
}

/** Derive a tab's rendered kind and in-memory text from a loaded file. */
function tabFieldsFor(
  path: string,
  loaded: LoadedFile
): { kind: TabKind; source: string } {
  if (loaded.kind === "image") return { kind: "image", source: "" };
  if (loaded.kind === "binary") return { kind: "binary", source: "" };
  return { kind: fileKindForPath(path), source: loaded.text };
}

export default function App() {
  const [folderPath, setFolderPath] = useState<string | null>(null);
  const [folderName, setFolderName] = useState<string>("");
  const [{ panes, focusedPaneId }, setPaneState] = useState<{
    panes: PaneState[];
    focusedPaneId: string;
  }>(() => {
    const first = makePane();
    return { panes: [first], focusedPaneId: first.id };
  });
  const focusPane = useCallback((id: string) => {
    setPaneState((prev) =>
      prev.focusedPaneId === id ? prev : { ...prev, focusedPaneId: id }
    );
  }, []);
  const [splitRatio, setSplitRatio] = useState<number>(DEFAULT_SPLIT_RATIO);
  const [error, setError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<string>("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [outlineVisible, setOutlineVisible] = useState(false);
  const [quickOpenVisible, setQuickOpenVisible] = useState(false);
  const [recentFolders, setRecentFolders] = useState<string[]>([]);
  // What was open last time is read from disk before anything is shown, so
  // the window never flashes its empty state first.
  const [booted, setBooted] = useState(false);
  // True while a folder's saved tabs are being reloaded: nothing else may
  // open a default file or save the (still empty) layout in the meantime.
  const [restoring, setRestoring] = useState(false);
  const store = useMemo(() => createSessionStore(), []);
  const label = useMemo(() => windowLabel(), []);
  // Tab-drag state. Tauri's `dragDropEnabled: true` (needed for folder-drop
  // onto the window) disables HTML5 drag in the webview, so we run our own
  // mouse-based drag instead. `dragSourcePaneId` is non-null once a drag
  // crosses the movement threshold; `hoverZone` is the zone under the cursor.
  const [dragSourcePaneId, setDragSourcePaneId] = useState<string | null>(null);
  const [hoverZone, setHoverZone] = useState<{
    paneId: string;
    zone: DropZone;
  } | null>(null);
  // Per-pane find-in-page state. Visible bars are independent across panes;
  // `focusBump` is incremented when ⌘F is pressed while already visible so
  // the SearchBar can re-focus its input.
  const [paneSearch, setPaneSearch] = useState<
    Record<string, { visible: boolean; query: string; focusBump: number }>
  >({});

  const {
    files,
    error: filesError,
    refresh: refreshFolder,
  } = useFolderFiles(folderPath);

  // Per-path edit/refresh tracking. Paths are unique across all panes (we
  // dedupe at openTab time), so a path-keyed map remains correct.
  const editingCountRef = useRef<Map<string, number>>(new Map());
  const pendingRefreshRef = useRef<Set<string>>(new Set());
  // Saves for one file run strictly one after another, so a quick second
  // edit is checked against the result of the first, not a half-written file.
  const saveQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const panesRef = useRef<PaneState[]>(panes);
  const focusedPaneIdRef = useRef<string>(focusedPaneId);
  const navigationIdRef = useRef(0);
  // Saved reading positions and table settings, by file path.
  const fileStatesRef = useRef<Map<string, FileState>>(new Map());
  // Bumped whenever the folder changes, so a slow restore can tell it has
  // been overtaken.
  const restoreIdRef = useRef(0);
  // Back / forward stacks, per pane.
  const historyRef = useRef<Map<string, { back: Place[]; forward: Place[] }>>(
    new Map()
  );
  const [, setHistoryTick] = useState(0);
  const splitRatioRef = useRef<number>(splitRatio);
  const panesRowRef = useRef<HTMLDivElement | null>(null);
  const splitDragRef = useRef<{ rect: DOMRect } | null>(null);
  // Mouse-down origin recorded by TabBar; only promoted to a real drag once
  // movement exceeds DRAG_THRESHOLD_PX.
  const dragOriginRef = useRef<{
    sourcePaneId: string;
    path: string;
    startX: number;
    startY: number;
  } | null>(null);
  const dragSourcePaneIdRef = useRef<string | null>(null);
  // Set when a drag actually started (past threshold). Read by onActivateTab
  // to suppress the click that follows the mouseup of the drag.
  const dragSuppressClickRef = useRef<boolean>(false);

  useEffect(() => {
    panesRef.current = panes;
  }, [panes]);
  useEffect(() => {
    focusedPaneIdRef.current = focusedPaneId;
  }, [focusedPaneId]);
  useEffect(() => {
    splitRatioRef.current = splitRatio;
  }, [splitRatio]);
  useEffect(() => {
    dragSourcePaneIdRef.current = dragSourcePaneId;
  }, [dragSourcePaneId]);

  useEffect(() => {
    if (filesError) setError(filesError);
  }, [filesError]);

  const focusedPane: PaneState =
    panes.find((p) => p.id === focusedPaneId) ?? panes[0];
  const activeTab: Tab | undefined = focusedPane.tabs[focusedPane.activeIndex];
  const activePath = activeTab?.path ?? null;

  const openPaths = useMemo(
    () => new Set(allOpenPaths(panes)),
    [panes]
  );

  // Tab basenames for display, keyed by path. Resolved async via Tauri's
  // path lib for any newly-seen path.
  const [basenamesByPath, setBasenamesByPath] = useState<Map<string, string>>(
    new Map()
  );
  useEffect(() => {
    let cancelled = false;
    const paths = Array.from(new Set(allOpenPaths(panes)));
    // Compute basenames only for paths we don't already know.
    const missing = paths.filter((p) => !basenamesByPath.has(p));
    if (missing.length === 0) return;
    Promise.all(missing.map((p) => basename(p).catch(() => p))).then(
      (names) => {
        if (cancelled) return;
        setBasenamesByPath((prev) => {
          const next = new Map(prev);
          missing.forEach((p, i) => next.set(p, names[i]));
          return next;
        });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [panes, basenamesByPath]);

  const updateTab = useCallback(
    (path: string, mutator: (t: Tab) => Tab) => {
      setPaneState((prev) => ({
        ...prev,
        panes: prev.panes.map((p) => ({
          ...p,
          tabs: p.tabs.map((t) => (t.path === path ? mutator(t) : t)),
        })),
      }));
    },
    []
  );

  const refreshTab = useCallback(async (path: string) => {
    try {
      const fields = tabFieldsFor(path, await loadFile(path));
      setPaneState((prev) => ({
        ...prev,
        panes: prev.panes.map((p) => ({
          ...p,
          tabs: p.tabs.map((t) =>
            t.path === path
              ? { ...t, ...fields, revision: (t.revision ?? 0) + 1 }
              : t
          ),
        })),
      }));
      setError(null);
    } catch (e) {
      setError(`load: ${errorMessage(e)}`);
    }
  }, []);

  const onWatcherChange = useCallback(
    (path: string) => {
      const editing = editingCountRef.current.get(path) ?? 0;
      if (editing > 0) {
        pendingRefreshRef.current.add(path);
        return;
      }
      void refreshTab(path);
    },
    [refreshTab]
  );

  const onEditStart = useCallback((path: string) => {
    const next = (editingCountRef.current.get(path) ?? 0) + 1;
    editingCountRef.current.set(path, next);
  }, []);

  const onEditEnd = useCallback(
    (path: string) => {
      const next = Math.max(0, (editingCountRef.current.get(path) ?? 0) - 1);
      editingCountRef.current.set(path, next);
      if (next === 0 && pendingRefreshRef.current.has(path)) {
        pendingRefreshRef.current.delete(path);
        void refreshTab(path);
      }
    },
    [refreshTab]
  );

  const onSourceCommit = useCallback(
    (path: string, base: string, next: string) => {
      // Show the edit straight away; the save below confirms or corrects it.
      updateTab(path, (t) => ({ ...t, source: next }));
      setSaveStatus("saving…");

      const save = async () => {
        try {
          // The view can be behind the file: reloads are held back while a
          // cell or block is being edited, and another tool (an agent, an
          // editor, git) may have written in the meantime. Writing `next`
          // as-is would silently undo that change, so look first.
          let disk: LoadedFile | null = null;
          try {
            disk = await loadFile(path);
          } catch {
            // Unreadable (e.g. deleted): fall through and write, as before.
          }
          let toWrite = next;
          if (disk && (disk.kind !== "text" || disk.text !== base)) {
            const merged =
              disk.kind === "text" ? rebaseEdit(base, next, disk.text) : null;
            if (merged == null) {
              // Same spot changed on both sides: keep the file, drop the
              // edit, and say so rather than guess.
              setSaveStatus("");
              await refreshTab(path);
              // After the reload, which clears the error line on success.
              setError(
                "save: this file changed on disk where you were editing — your edit was not saved"
              );
              return;
            }
            toWrite = merged;
            updateTab(path, (t) => ({ ...t, source: merged }));
          }
          await writeFile(path, toWrite);
          setSaveStatus("saved");
          setTimeout(() => setSaveStatus(""), 1200);
        } catch (e) {
          setSaveStatus("");
          setError(`save: ${errorMessage(e)}`);
        }
      };

      const queue = saveQueueRef.current;
      const job = (queue.get(path) ?? Promise.resolve()).then(save);
      queue.set(path, job);
      void job.finally(() => {
        if (queue.get(path) === job) queue.delete(path);
      });
    },
    [updateTab, refreshTab]
  );

  const saveFileState = useCallback(
    (path: string, change: (prev: FileState) => FileState) => {
      const prev = fileStatesRef.current.get(path) ?? { usedAt: 0 };
      const next = { ...change(prev), usedAt: Date.now() };
      const worthKeeping = next.position !== undefined || !!next.tables;
      if (worthKeeping) fileStatesRef.current.set(path, next);
      else fileStatesRef.current.delete(path);
      store.update({ files: { [path]: worthKeeping ? next : null } });
    },
    [store]
  );

  const onTableChange = useCallback(
    (path: string, tableKey: string, change: Partial<TableView>) => {
      const merge = (tables: Record<string, TableView>) => {
        const view: TableView = { ...tables[tableKey], ...change };
        if (!view.widths) delete view.widths;
        if (!view.nowrap) delete view.nowrap;
        const next = { ...tables };
        if (view.widths || view.nowrap) next[tableKey] = view;
        else delete next[tableKey];
        return next;
      };
      updateTab(path, (t) => ({ ...t, tables: merge(t.tables) }));
      saveFileState(path, (prev) => {
        const tables = merge(prev.tables ?? {});
        return {
          ...prev,
          tables: Object.keys(tables).length > 0 ? tables : undefined,
        };
      });
    },
    [updateTab, saveFileState]
  );

  const onPositionChange = useCallback(
    (path: string, position: ReadingPosition) => {
      const atTop = position.block === 0 && position.frac === 0;
      saveFileState(path, (prev) => ({
        ...prev,
        position: atTop ? undefined : position,
      }));
    },
    [saveFileState]
  );

  /** A tab for a freshly loaded file, with whatever was saved about it. */
  const makeTab = useCallback(
    (path: string, loaded: LoadedFile, navigation?: Tab["navigation"]): Tab => {
      const saved = fileStatesRef.current.get(path);
      const nav =
        navigation ??
        (saved?.position
          ? { id: ++navigationIdRef.current, position: saved.position }
          : undefined);
      return {
        path,
        ...tabFieldsFor(path, loaded),
        revision: 0,
        tables: saved?.tables ?? {},
        ...(nav ? { navigation: nav } : {}),
      };
    },
    []
  );

  /** Remember where `paneId` is now, as somewhere "back" returns to. */
  const recordPlace = useCallback((paneId: string) => {
    const pane = panesRef.current.find((p) => p.id === paneId);
    const tab = pane?.tabs[pane.activeIndex];
    if (!tab) return;
    let history = historyRef.current.get(paneId);
    if (!history) {
      history = { back: [], forward: [] };
      historyRef.current.set(paneId, history);
    }
    history.back.push({ path: tab.path, position: positionOnScreen(tab.path) });
    if (history.back.length > HISTORY_LIMIT) history.back.shift();
    history.forward = [];
    setHistoryTick((n) => n + 1);
  }, []);

  const openTab = useCallback(
    async (
      path: string,
      paneId?: string,
      hash?: string,
      opts: { position?: ReadingPosition; record?: boolean } = {}
    ) => {
      const target = paneId ?? focusedPaneIdRef.current;
      const navigation =
        hash !== undefined
          ? { hash, id: ++navigationIdRef.current }
          : opts.position
            ? { position: opts.position, id: ++navigationIdRef.current }
            : undefined;
      // Going somewhere else — another file, or another part of this one —
      // is a step that "back" should undo.
      const record = (changingPaneId: string) => {
        if (opts.record === false) return;
        const pane = panesRef.current.find((p) => p.id === changingPaneId);
        const active = pane?.tabs[pane.activeIndex];
        if (active && (active.path !== path || hash !== undefined)) {
          recordPlace(changingPaneId);
        }
      };
      // If already open in any pane, just activate it there and shift focus.
      const existing = findPaneByPath(panesRef.current, path);
      if (existing) {
        record(existing.paneId);
        setPaneState((prev) =>
          activatePath(prev.panes, path, prev.focusedPaneId, navigation)
        );
        setError(null);
        return;
      }
      try {
        const newTab = makeTab(path, await loadFile(path), navigation);
        // A folder switch or pane close must not resurrect a late file load.
        if (!panesRef.current.some((p) => p.id === target)) return;
        record(target);
        setPaneState((prev) => {
          if (!prev.panes.some((p) => p.id === target)) return prev;
          return addTabToPane(prev.panes, target, newTab);
        });
        setError(null);
      } catch (e) {
        if (panesRef.current.some((p) => p.id === target)) {
          setError(`load: ${errorMessage(e)}`);
        }
      }
    },
    [makeTab, recordPlace]
  );

  /** Step back (-1) or forward (1) through the focused pane's history. */
  const go = useCallback(
    (direction: -1 | 1) => {
      const paneId = focusedPaneIdRef.current;
      const history = historyRef.current.get(paneId);
      if (!history) return;
      const from = direction < 0 ? history.back : history.forward;
      const to = direction < 0 ? history.forward : history.back;
      const place = from.pop();
      if (!place) return;
      const pane = panesRef.current.find((p) => p.id === paneId);
      const tab = pane?.tabs[pane.activeIndex];
      if (tab) to.push({ path: tab.path, position: positionOnScreen(tab.path) });
      setHistoryTick((n) => n + 1);
      void openTab(place.path, paneId, undefined, {
        position: place.position ?? TOP,
        record: false,
      });
    },
    [openTab]
  );
  const goBack = useCallback(() => go(-1), [go]);
  const goForward = useCallback(() => go(1), [go]);

  const onOpenFile = useCallback(
    (path: string, paneId: string, hash?: string) => {
      void openTab(path, paneId, hash);
    },
    [openTab]
  );

  const onActivateTab = useCallback((paneId: string, index: number) => {
    // The click event fires after a drag's mouseup. If a drag actually
    // happened, skip activation and clear the flag for the next interaction.
    if (dragSuppressClickRef.current) {
      dragSuppressClickRef.current = false;
      return;
    }
    const pane = panesRef.current.find((p) => p.id === paneId);
    if (pane && pane.activeIndex !== index) recordPlace(paneId);
    setPaneState((prev) => ({
      panes: prev.panes.map((p) =>
        p.id === paneId ? { ...p, activeIndex: index } : p
      ),
      focusedPaneId: paneId,
    }));
  }, [recordPlace]);

  const onCloseTab = useCallback((paneId: string, index: number) => {
    const closed = panesRef.current
      .find((p) => p.id === paneId)
      ?.tabs[index];
    const r = closeTabInPane(
      panesRef.current,
      paneId,
      index,
      splitRatioRef.current,
      focusedPaneIdRef.current
    );
    setPaneState({ panes: r.panes, focusedPaneId: r.focusedPaneId });
    setSplitRatio(r.splitRatio);
    // Prune search state for panes that no longer exist.
    setPaneSearch((prev) => {
      const live = new Set(r.panes.map((p) => p.id));
      let changed = false;
      const next: typeof prev = {};
      for (const [k, v] of Object.entries(prev)) {
        if (live.has(k)) next[k] = v;
        else changed = true;
      }
      return changed ? next : prev;
    });
    // If the path is no longer open anywhere, drop its tracking.
    if (closed) {
      const stillOpen = r.panes.some((p) =>
        p.tabs.some((t) => t.path === closed.path)
      );
      if (!stillOpen) {
        editingCountRef.current.delete(closed.path);
        pendingRefreshRef.current.delete(closed.path);
      }
    }
  }, []);

  const closeActiveTab = useCallback(() => {
    const pane = panesRef.current.find((p) => p.id === focusedPaneIdRef.current);
    if (!pane || pane.tabs.length === 0) return;
    onCloseTab(pane.id, pane.activeIndex);
  }, [onCloseTab]);

  const cycleTab = useCallback(
    (direction: 1 | -1) => {
      const paneId = focusedPaneIdRef.current;
      const pane = panesRef.current.find((p) => p.id === paneId);
      if (pane && pane.tabs.length > 1) recordPlace(paneId);
      setPaneState((prev) => ({
        ...prev,
        panes: cycleActiveTab(prev.panes, paneId, direction),
      }));
    },
    [recordPlace]
  );
  const nextTab = useCallback(() => cycleTab(1), [cycleTab]);
  const prevTab = useCallback(() => cycleTab(-1), [cycleTab]);

  const onTabMouseDown = useCallback(
    (paneId: string, path: string, e: ReactMouseEvent) => {
      // Reset the "ignore next click" flag from any prior interaction.
      dragSuppressClickRef.current = false;
      dragOriginRef.current = {
        sourcePaneId: paneId,
        path,
        startX: e.clientX,
        startY: e.clientY,
      };
      // Suppress text selection from the first pixel of a potential drag —
      // BEFORE we know whether it'll cross the threshold. Avoids the brief
      // window where the browser selects text in the markdown content as the
      // cursor passes through it. We do NOT preventDefault() here because
      // that would also block focus changes (e.g., blurring an editing cell).
      document.body.classList.add("tab-mousedown");
    },
    []
  );

  // Window-level mouse tracking for the in-progress tab drag.
  useEffect(() => {
    function hitTestZone(
      x: number,
      y: number
    ): { paneId: string; zone: DropZone } | null {
      const el = document.elementFromPoint(x, y);
      if (!el) return null;
      const zoneEl = el.closest<HTMLElement>("[data-drop-zone]");
      if (!zoneEl) return null;
      const paneId = zoneEl.dataset.paneId;
      const zone = zoneEl.dataset.dropZone as DropZone | undefined;
      if (!paneId || !zone) return null;
      return { paneId, zone };
    }

    function onMove(e: MouseEvent) {
      const origin = dragOriginRef.current;
      if (!origin) return;
      const dx = e.clientX - origin.startX;
      const dy = e.clientY - origin.startY;
      const isDragging = Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX;
      if (!isDragging) return;
      // Promote to a real drag the first time we cross the threshold.
      if (dragSourcePaneIdRef.current !== origin.sourcePaneId) {
        setDragSourcePaneId(origin.sourcePaneId);
        dragSuppressClickRef.current = true;
        document.body.classList.add("tab-dragging");
        // Clear any selection that snuck in before tab-mousedown took effect
        // (some content elements may override user-select).
        window.getSelection()?.removeAllRanges();
      }
      const hit = hitTestZone(e.clientX, e.clientY);
      // Only consider hits on a different pane unless this pane is allowed
      // to split itself (single-pane mode with multiple tabs).
      setHoverZone((prev) => {
        if (!hit) return prev === null ? prev : null;
        if (prev?.paneId === hit.paneId && prev.zone === hit.zone) return prev;
        return hit;
      });
    }

    function onUp(e: MouseEvent) {
      const origin = dragOriginRef.current;
      dragOriginRef.current = null;
      if (!origin) return;
      const wasDragging = dragSourcePaneIdRef.current === origin.sourcePaneId;
      document.body.classList.remove("tab-mousedown", "tab-dragging");
      if (wasDragging) {
        const hit = hitTestZone(e.clientX, e.clientY);
        if (hit) {
          const r = movePaneTab(
            panesRef.current,
            {
              fromPaneId: origin.sourcePaneId,
              toPaneId: hit.paneId,
              path: origin.path,
              zone: hit.zone,
            },
            splitRatioRef.current
          );
          setPaneState({
            panes: r.panes,
            focusedPaneId: r.focusedPaneId,
          });
          setSplitRatio(r.splitRatio);
        }
      }
      setDragSourcePaneId(null);
      setHoverZone(null);
    }

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  const onSelectFile = useCallback(
    (path: string) => {
      void openTab(path);
    },
    [openTab]
  );

  const onFileContextMenu = useCallback((path: string) => {
    void showFileContextMenu(
      path,
      (filePath) => {
        void revealItemInDir(filePath)
          .then(() => setError(null))
          .catch((e) => setError(`reveal: ${errorMessage(e)}`));
      },
      (filePath) => {
        void openPath(filePath)
          .then(() => setError(null))
          .catch((e) => setError(`open: ${errorMessage(e)}`));
      }
    ).catch((e) => setError(`menu: ${errorMessage(e)}`));
  }, []);

  // Auto-pick a file when the folder loads / changes. Prefer test.md, then the
  // first markdown file, then the first file of any kind — so a fresh open
  // lands on readable prose rather than, say, a binary.
  useEffect(() => {
    if (!folderPath || restoring || files.length === 0) return;
    // Only auto-pick when nothing is open yet (fresh folder open).
    if (allOpenPaths(panesRef.current).length > 0) return;
    const test = files.find((f) => f.name === "test.md");
    const firstMarkdown = files.find(
      (f) => fileKindForPath(f.path) === "markdown"
    );
    const first = test ?? firstMarkdown ?? files[0];
    void openTab(first.path, undefined, undefined, { record: false });
  }, [files, folderPath, restoring, openTab]);

  /**
   * Reopen a saved set of tabs. Files that can no longer be read are left
   * out (and forgotten). Resolves to false if nothing could be reopened, or
   * the folder changed again while loading.
   */
  const restoreLayout = useCallback(
    async (layout: Layout, id: number): Promise<boolean> => {
      const seen = new Set<string>();
      const restored: PaneState[] = [];
      let focused = 0;
      for (let i = 0; i < layout.panes.length; i++) {
        const saved = layout.panes[i];
        const paths = saved.tabs.filter((path) => {
          if (seen.has(path)) return false;
          seen.add(path);
          return true;
        });
        const loaded = await Promise.all(
          paths.map(async (path) => {
            try {
              return makeTab(path, await loadFile(path));
            } catch {
              fileStatesRef.current.delete(path);
              store.update({ files: { [path]: null } });
              return null;
            }
          })
        );
        const tabs = loaded.filter((t): t is Tab => t !== null);
        if (tabs.length === 0) continue;
        const activePath = saved.tabs[saved.active];
        const active = tabs.findIndex((t) => t.path === activePath);
        if (i === layout.focused) focused = restored.length;
        restored.push(makePane(tabs, Math.max(0, active)));
      }
      if (restoreIdRef.current !== id || restored.length === 0) return false;
      setPaneState({
        panes: restored,
        focusedPaneId: restored[Math.min(focused, restored.length - 1)].id,
      });
      setSplitRatio(
        restored.length === 2
          ? Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, layout.splitRatio))
          : DEFAULT_SPLIT_RATIO
      );
      return true;
    },
    [makeTab, store]
  );

  const resetTabs = useCallback(() => {
    const fresh = makePane();
    setPaneState({ panes: [fresh], focusedPaneId: fresh.id });
    setSplitRatio(DEFAULT_SPLIT_RATIO);
    setBasenamesByPath(new Map());
    editingCountRef.current.clear();
    pendingRefreshRef.current.clear();
    historyRef.current.clear();
  }, []);

  /**
   * Show `absPath` in the sidebar. Normally this starts over with the tabs
   * that were open the last time this folder was (or a default file);
   * `keepTabs` instead keeps what's open now — for turning a single open
   * file into a view of its folder.
   */
  const openFolder = useCallback(
    async (absPath: string, opts: { keepTabs?: boolean } = {}) => {
      const id = ++restoreIdRef.current;
      const saved = opts.keepTabs
        ? undefined
        : store.current().folders[absPath]?.layout;
      if (!opts.keepTabs) resetTabs();
      setRestoring(hasTabs(saved));
      setFolderPath(absPath);
      setError(null);
      store.update({ recentFolder: absPath });
      setRecentFolders(store.current().recentFolders);
      try {
        const name = await basename(absPath);
        setFolderName(name);
        void getCurrentWebviewWindow().setTitle(`${name} — wyde`);
      } catch {
        setFolderName(absPath);
      }
      if (saved && hasTabs(saved)) {
        try {
          await restoreLayout(saved, id);
        } finally {
          if (restoreIdRef.current === id) setRestoring(false);
        }
      }
    },
    [store, resetTabs, restoreLayout]
  );

  const closeFolder = useCallback(() => {
    restoreIdRef.current++;
    setRestoring(false);
    setFolderPath(null);
    setFolderName("");
    resetTabs();
    void getCurrentWebviewWindow().setTitle("wyde");
  }, [resetTabs]);

  /**
   * Open paths that arrived from outside the app — dropped on the window,
   * chosen in a dialog, or double-clicked in Finder. A folder becomes the
   * window's folder; files open as tabs, whether or not a folder is open.
   */
  const openOutside = useCallback(
    async (paths: string[]) => {
      const kinds = await Promise.all(paths.map((p) => pathKind(p)));
      const folder = paths.find((_, i) => kinds[i] === "dir");
      if (folder) await openFolder(folder);
      for (let i = 0; i < paths.length; i++) {
        if (kinds[i] === "file") await openTab(paths[i]);
      }
    },
    [openFolder, openTab]
  );

  const pickFolder = useCallback(async () => {
    try {
      const picked = await openDialog({ directory: true, multiple: false });
      if (typeof picked === "string") void openFolder(picked);
    } catch (e) {
      setError(`open: ${errorMessage(e)}`);
    }
  }, [openFolder]);

  const pickFile = useCallback(async () => {
    try {
      const picked = await openDialog({ directory: false, multiple: true });
      const paths =
        typeof picked === "string"
          ? [picked]
          : Array.isArray(picked)
            ? picked
            : [];
      if (paths.length > 0) void openOutside(paths);
    } catch (e) {
      setError(`open: ${errorMessage(e)}`);
    }
  }, [openOutside]);

  const newWindow = useCallback(() => createWindow(newWindowLabel()), []);

  const onDropped = useCallback(
    (paths: string[]) => {
      void openOutside(paths);
    },
    [openOutside]
  );

  // On launch: bring back what was open last time, then anything the system
  // asked wyde to open (a file double-clicked in Finder).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const session = await store.load();
        if (cancelled) return;
        fileStatesRef.current = new Map(Object.entries(session.files));
        setRecentFolders(session.recentFolders);
        setSidebarCollapsed(session.prefs.sidebarCollapsed ?? false);
        setOutlineVisible(session.prefs.outline ?? false);

        let mine: WindowState | undefined = session.windows[label];
        const alone =
          label === "main" &&
          (await getAllWebviewWindows().catch(() => [])).length <= 1;
        if (cancelled) return;
        if (alone) {
          // A fresh launch: every saved window is from the last run. This
          // window takes one and reopens the others under new labels.
          const saved = Object.entries(session.windows).filter(
            ([, w]) => w.folder !== null || hasTabs(w.layout)
          );
          const own = saved.find(([l]) => l === "main") ?? saved[0];
          mine = own?.[1];
          const windows: Record<string, WindowState | null> = {};
          for (const l of Object.keys(session.windows)) windows[l] = null;
          if (mine) windows.main = mine;
          const reopen: string[] = [];
          for (const entry of saved) {
            if (entry === own) continue;
            const l = newWindowLabel();
            windows[l] = entry[1];
            reopen.push(l);
          }
          store.update({ windows });
          if (reopen.length > 0) {
            // On disk before the new windows start up and look for it.
            await store.flush();
            for (const l of reopen) createWindow(l);
          }
        }
        if (mine?.folder && (await pathKind(mine.folder)) === "dir") {
          if (!cancelled) await openFolder(mine.folder);
        } else if (mine?.layout && hasTabs(mine.layout)) {
          await restoreLayout(mine.layout, ++restoreIdRef.current);
        }
      } finally {
        if (!cancelled) setBooted(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Once per window. Everything used here is stable for its lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Files handed over by macOS. The window in front takes them; the others
  // look a moment later and find the queue already empty.
  useEffect(() => {
    if (!booted) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    const take = () => {
      void takeOpenedFiles().then((paths) => {
        if (!cancelled && paths.length > 0) void openOutside(paths);
      });
    };
    void onFilesOpened(() => {
      if (document.hasFocus()) take();
      else setTimeout(take, 300);
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    take();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [booted, openOutside]);

  // Remember what's open. Only paths are stored; `layoutJson` changes when
  // a tab opens, closes, moves or is switched to — not on every edit.
  const layoutJson = useMemo(
    () => JSON.stringify(layoutOf(panes, focusedPaneId, splitRatio)),
    [panes, focusedPaneId, splitRatio]
  );
  useEffect(() => {
    if (!booted || restoring) return;
    const layout = JSON.parse(layoutJson) as Layout;
    const patch: SessionPatch = {
      windows: {
        [label]: folderPath
          ? { folder: folderPath }
          : hasTabs(layout)
            ? { folder: null, layout }
            : null,
      },
    };
    if (folderPath) {
      patch.folders = { [folderPath]: { layout, usedAt: Date.now() } };
    }
    store.update(patch);
  }, [booted, restoring, layoutJson, folderPath, label, store]);

  useEffect(() => {
    if (!booted) return;
    store.update({ prefs: { sidebarCollapsed, outline: outlineVisible } });
  }, [booted, sidebarCollapsed, outlineVisible, store]);

  // Save promptly when the window loses focus or is closed. A window closed
  // while others stay open is dropped from the list to reopen next launch;
  // the last one standing is kept, since closing it quits the app.
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    try {
      void getCurrentWebviewWindow()
        .onCloseRequested(async () => {
          try {
            if ((await getAllWebviewWindows()).length > 1) {
              store.update({ windows: { [label]: null } });
            }
            // Never hold the window open for long over a save.
            await Promise.race([
              store.flush(),
              new Promise((done) => setTimeout(done, 1000)),
            ]);
          } catch {
            // Closing matters more than saving.
          }
        })
        .then((fn) => {
          if (cancelled) fn();
          else unlisten = fn;
        })
        .catch(() => {});
    } catch {
      // Not running inside the app shell.
    }
    const flush = () => void store.flush();
    window.addEventListener("blur", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      cancelled = true;
      unlisten?.();
      window.removeEventListener("blur", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, [store, label]);

  // Forget history for panes that have closed.
  useEffect(() => {
    const live = new Set(panes.map((p) => p.id));
    for (const id of historyRef.current.keys()) {
      if (!live.has(id)) historyRef.current.delete(id);
    }
  }, [panes]);

  // The back / forward buttons some mice have.
  useEffect(() => {
    function onMouseUp(e: MouseEvent) {
      if (e.button === 3) go(-1);
      else if (e.button === 4) go(1);
    }
    window.addEventListener("mouseup", onMouseUp);
    return () => window.removeEventListener("mouseup", onMouseUp);
  }, [go]);

  const toggleOutline = useCallback(() => setOutlineVisible((v) => !v), []);
  const openQuickOpen = useCallback(() => setQuickOpenVisible(true), []);
  const closeQuickOpen = useCallback(() => setQuickOpenVisible(false), []);

  const quickOpenItems = useMemo<QuickOpenItem[]>(
    () => [
      ...files.map((f) => ({
        path: f.path,
        label: f.name,
        kind: "file" as const,
      })),
      ...recentFolders
        .filter((p) => p !== folderPath)
        .map((p) => ({ path: p, label: p, kind: "folder" as const })),
    ],
    [files, recentFolders, folderPath]
  );

  const onQuickOpenPick = useCallback(
    (item: QuickOpenItem) => {
      setQuickOpenVisible(false);
      if (item.kind === "folder") void openFolder(item.path);
      else void openTab(item.path);
    },
    [openFolder, openTab]
  );

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((c) => !c);
  }, []);

  const refreshActiveTab = useCallback(() => {
    refreshFolder();
    if (!activePath) return;
    pendingRefreshRef.current.delete(activePath);
    void refreshTab(activePath);
  }, [activePath, refreshTab, refreshFolder]);

  const openFindInFocusedPane = useCallback(() => {
    const id = focusedPaneIdRef.current;
    setPaneSearch((prev) => {
      const cur = prev[id];
      return {
        ...prev,
        [id]: {
          visible: true,
          query: cur?.query ?? "",
          focusBump: (cur?.focusBump ?? 0) + 1,
        },
      };
    });
  }, []);

  const onSearchQueryChange = useCallback((paneId: string, query: string) => {
    setPaneSearch((prev) => {
      const cur = prev[paneId];
      if (!cur) return prev;
      if (cur.query === query) return prev;
      return { ...prev, [paneId]: { ...cur, query } };
    });
  }, []);

  const onSearchClose = useCallback((paneId: string) => {
    setPaneSearch((prev) => {
      const cur = prev[paneId];
      if (!cur || !cur.visible) return prev;
      return { ...prev, [paneId]: { ...cur, visible: false } };
    });
  }, []);

  const openExternalUrl = useCallback((url: string) => {
    void openUrl(url).catch((err) => {
      console.error("openUrl failed:", err);
    });
  }, []);

  // Split divider drag (mouse-based, mirrors Sidebar.tsx pattern).
  useEffect(() => {
    function onMove(e: MouseEvent) {
      const s = splitDragRef.current;
      if (!s) return;
      const fraction = (e.clientX - s.rect.left) / s.rect.width;
      const next = Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, fraction));
      setSplitRatio(next);
    }
    function onUp() {
      if (splitDragRef.current) {
        splitDragRef.current = null;
        document.body.classList.remove("resizing");
      }
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  function startSplitDrag(e: ReactMouseEvent) {
    if (!panesRowRef.current) return;
    e.preventDefault();
    splitDragRef.current = {
      rect: panesRowRef.current.getBoundingClientRect(),
    };
    document.body.classList.add("resizing");
  }

  useDragDropFolder(onDropped);
  useGlobalShortcuts({
    onOpenFolder: pickFolder,
    onNewWindow: newWindow,
    onToggleSidebar: toggleSidebar,
    onRefresh: refreshActiveTab,
    onCloseTab: closeActiveTab,
    onNextTab: nextTab,
    onPrevTab: prevTab,
    onFindInPage: openFindInFocusedPane,
    onToggleTheme: toggleTheme,
    onOpenFile: pickFile,
    onQuickOpen: openQuickOpen,
    onToggleOutline: toggleOutline,
    onBack: goBack,
    onForward: goForward,
  });
  const zoom = useZoom();
  const themePreference = useThemePreference();

  const activeBasename = activePath ? basenamesByPath.get(activePath) : undefined;
  const isDragInFlight = dragSourcePaneId !== null;
  const sourcePane = dragSourcePaneId
    ? panes.find((p) => p.id === dragSourcePaneId)
    : null;
  const sourceHasMultipleTabs = (sourcePane?.tabs.length ?? 0) > 1;

  const totalOpenTabs = panes.reduce((n, p) => n + p.tabs.length, 0);

  const history = historyRef.current.get(focusedPaneId);
  const canGoBack = (history?.back.length ?? 0) > 0;
  const canGoForward = (history?.forward.length ?? 0) > 0;
  // With no folder open, the window is named after the file being read.
  const looseFile = !folderPath && activePath ? activePath : null;
  useEffect(() => {
    if (!booted || folderPath) return;
    try {
      void getCurrentWebviewWindow().setTitle(
        looseFile ? `${nameOf(looseFile)} — wyde` : "wyde"
      );
    } catch {
      // Not running inside the app shell.
    }
  }, [booted, folderPath, looseFile]);

  return (
    <div className="app" style={{ zoom }}>
      <header className="topbar">
        {(folderPath || looseFile) && (
          <>
            {folderPath && (
              <button
                type="button"
                className="topbar-action topbar-toggle"
                onClick={toggleSidebar}
                title={
                  sidebarCollapsed ? "Show sidebar (⌘B)" : "Hide sidebar (⌘B)"
                }
                aria-label="Toggle sidebar"
              >
                ≡
              </button>
            )}
            <button
              type="button"
              className="topbar-action topbar-nav"
              onClick={goBack}
              disabled={!canGoBack}
              title="Back (⌘[)"
              aria-label="Back"
            >
              ‹
            </button>
            <button
              type="button"
              className="topbar-action topbar-nav"
              onClick={goForward}
              disabled={!canGoForward}
              title="Forward (⌘])"
              aria-label="Forward"
            >
              ›
            </button>
          </>
        )}
        {folderPath ? (
          <>
            <button
              type="button"
              className="folder-btn"
              onClick={pickFolder}
              title={folderPath}
            >
              {folderName || folderPath}
            </button>
            <span className="topbar-sep">/</span>
            <span className="filename">{activeBasename ?? "(no file)"}</span>
          </>
        ) : looseFile ? (
          <>
            <button
              type="button"
              className="folder-btn"
              onClick={() =>
                void openFolder(dirname(looseFile), { keepTabs: true })
              }
              title={`Show this file's folder in the sidebar\n${dirname(looseFile)}`}
            >
              {nameOf(dirname(looseFile))}
            </button>
            <span className="topbar-sep">/</span>
            <span className="filename">
              {activeBasename ?? nameOf(looseFile)}
            </span>
          </>
        ) : (
          <span className="filename muted">(no folder)</span>
        )}
        {activePath && (
          <button
            type="button"
            className="topbar-action topbar-refresh"
            onClick={refreshActiveTab}
            title="Refresh (⌘R)"
            aria-label="Refresh file from disk"
          >
            ↻
          </button>
        )}
        {(folderPath || looseFile) && (
          <button type="button" className="topbar-action" onClick={closeFolder}>
            Close
          </button>
        )}
        <div className="topbar-spacer" />
        {activeTab?.kind === "markdown" && (
          <button
            type="button"
            className={`topbar-action${outlineVisible ? " active" : ""}`}
            onClick={toggleOutline}
            aria-pressed={outlineVisible}
            title="Show the document's headings (⌘⇧O)"
          >
            Outline
          </button>
        )}
        <select
          className="topbar-action topbar-theme"
          aria-label="Theme"
          title="Theme (⌘⇧L switches light / dark)"
          value={themePreference}
          onChange={(e) =>
            setThemePreference(e.target.value as ThemePreference)
          }
        >
          <option value="system">◐ Auto</option>
          <option value="light">☀ Light</option>
          <option value="dark">☾ Dark</option>
        </select>
        <button type="button" className="topbar-action" onClick={newWindow}>
          New Window
        </button>
        {saveStatus && <span className="save-status">{saveStatus}</span>}
        {error && <span className="error-inline">{error}</span>}
      </header>
      <div className="body">
        {folderPath && !sidebarCollapsed && (
          <Sidebar
            files={files}
            selectedPath={activePath}
            openPaths={openPaths}
            onSelect={onSelectFile}
            onFileContextMenu={onFileContextMenu}
          />
        )}
        <main className="main">
          {!booted ? (
            <div className="content" />
          ) : totalOpenTabs === 0 && !folderPath ? (
            <div className="content">
              <div className="content-inner">
                <div className="empty-state">
                  <h2>Drag a folder or file here</h2>
                  <p>or press ⌘O to pick a folder, ⌥⌘O for a file.</p>
                  <div className="empty-actions">
                    <button
                      type="button"
                      className="primary"
                      onClick={pickFolder}
                    >
                      Open Folder…
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      onClick={pickFile}
                    >
                      Open File…
                    </button>
                  </div>
                  {recentFolders.length > 0 && (
                    <div className="recent-folders">
                      <div className="recent-title">Recent folders</div>
                      {recentFolders.map((path) => (
                        <button
                          type="button"
                          key={path}
                          className="recent-folder"
                          onClick={() => void openFolder(path)}
                          title={path}
                        >
                          <span className="recent-name">{nameOf(path)}</span>
                          <span className="recent-path">{dirname(path)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="muted small">⌘N opens a new empty window.</p>
                </div>
              </div>
            </div>
          ) : totalOpenTabs === 0 ? (
            <div className="content">
              <div className="content-inner">
                <div className="empty-state">
                  <p className="muted">
                    {restoring ? "" : "no file selected"}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="panes-row" ref={panesRowRef}>
              {panes.map((pane, i) => {
                const flex =
                  panes.length === 2
                    ? i === 0
                      ? splitRatio
                      : 1 - splitRatio
                    : 1;
                return (
                  <Fragment key={pane.id}>
                    <div
                      className="pane-slot"
                      style={{ flex: `${flex} 1 0` }}
                    >
                      <Pane
                        pane={pane}
                        basenamesByPath={basenamesByPath}
                        isFocused={pane.id === focusedPaneId}
                        isDragInFlight={isDragInFlight}
                        isDragSource={dragSourcePaneId === pane.id}
                        canSplitSelf={
                          panes.length === 1 && sourceHasMultipleTabs
                        }
                        hoverZone={
                          hoverZone?.paneId === pane.id ? hoverZone.zone : null
                        }
                        searchState={
                          paneSearch[pane.id] ?? {
                            visible: false,
                            query: "",
                            focusBump: 0,
                          }
                        }
                        outlineVisible={outlineVisible}
                        onBeforeJump={recordPlace}
                        onSearchQueryChange={onSearchQueryChange}
                        onSearchClose={onSearchClose}
                        onActivateTab={onActivateTab}
                        onCloseTab={onCloseTab}
                        onTabMouseDown={onTabMouseDown}
                        onFocus={focusPane}
                        onSourceCommit={onSourceCommit}
                        onTableChange={onTableChange}
                        onPositionChange={onPositionChange}
                        onEditStart={onEditStart}
                        onEditEnd={onEditEnd}
                        onWatcherChange={onWatcherChange}
                        onOpenFile={onOpenFile}
                        onOpenUrl={openExternalUrl}
                      />
                    </div>
                    {panes.length === 2 && i === 0 && (
                      <div
                        className="split-divider"
                        onMouseDown={startSplitDrag}
                        aria-hidden
                      />
                    )}
                  </Fragment>
                );
              })}
            </div>
          )}
        </main>
      </div>
      {quickOpenVisible && (
        <QuickOpen
          items={quickOpenItems}
          placeholder={
            folderPath ? "Open a file by name…" : "Open a recent folder…"
          }
          onPick={onQuickOpenPick}
          onClose={closeQuickOpen}
        />
      )}
    </div>
  );
}

/**
 * What wyde remembers between launches, and the pure rules for reading,
 * merging and trimming it. Storage itself lives in {@link ./sessionStore}.
 *
 * Everything is keyed by absolute path and kept in one small JSON file in
 * the app's own data directory — never inside the folders being read.
 */

/** Where the reader was: which top-level block, and how far through it. */
export interface ReadingPosition {
  /** Index among the document's top-level blocks. */
  block: number;
  /**
   * 0–1: how much of that block is scrolled above the top of the view.
   * Negative when the view starts in the space above the block.
   */
  frac: number;
}

/** How one table is shown. Absent fields mean "the default". */
export interface TableView {
  /** Column widths the user dragged; otherwise columns fit their content. */
  widths?: number[];
  /** One line per row, long cells clipped, instead of wrapping. */
  nowrap?: boolean;
}

export interface FileState {
  position?: ReadingPosition;
  /** Keyed by table key — see {@link ./tableKey}. */
  tables?: Record<string, TableView>;
  /** When this entry last changed, for dropping the oldest. */
  usedAt: number;
}

export interface PaneLayout {
  tabs: string[];
  active: number;
}

export interface Layout {
  panes: PaneLayout[];
  /** Index of the focused pane. */
  focused: number;
  splitRatio: number;
}

export interface FolderState {
  layout: Layout;
  usedAt: number;
}

export interface WindowState {
  folder: string | null;
  /** Open files when the window has no folder; folders keep their own. */
  layout?: Layout;
}

export interface Prefs {
  sidebarCollapsed?: boolean;
  outline?: boolean;
}

export interface Session {
  version: 1;
  /** Windows that were open, by window label. */
  windows: Record<string, WindowState>;
  folders: Record<string, FolderState>;
  files: Record<string, FileState>;
  /** Most recent first. */
  recentFolders: string[];
  prefs: Prefs;
}

/** A change to merge into the stored session. `null` deletes an entry. */
export interface SessionPatch {
  windows?: Record<string, WindowState | null>;
  folders?: Record<string, FolderState | null>;
  files?: Record<string, FileState | null>;
  /** Moved to the front of the recent list. */
  recentFolder?: string;
  prefs?: Prefs;
}

export const MAX_FILES = 300;
export const MAX_FOLDERS = 50;
export const MAX_RECENT_FOLDERS = 10;

export function emptySession(): Session {
  return {
    version: 1,
    windows: {},
    folders: {},
    files: {},
    recentFolders: [],
    prefs: {},
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function readLayout(value: unknown): Layout | undefined {
  if (!isRecord(value) || !Array.isArray(value.panes)) return undefined;
  const panes: PaneLayout[] = [];
  for (const pane of value.panes) {
    if (!isRecord(pane) || !Array.isArray(pane.tabs)) continue;
    const tabs = pane.tabs.filter((t): t is string => typeof t === "string");
    panes.push({ tabs, active: finite(pane.active) ? pane.active : 0 });
  }
  return {
    // The app shows at most two panes side by side.
    panes: panes.slice(0, 2),
    focused: finite(value.focused) ? value.focused : 0,
    splitRatio: finite(value.splitRatio) ? value.splitRatio : 0.5,
  };
}

function readPosition(value: unknown): ReadingPosition | undefined {
  if (!isRecord(value) || !finite(value.block) || !finite(value.frac)) {
    return undefined;
  }
  return {
    block: Math.max(0, Math.floor(value.block)),
    frac: Math.min(1, Math.max(-50, value.frac)),
  };
}

function readTables(value: unknown): Record<string, TableView> | undefined {
  if (!isRecord(value)) return undefined;
  const out: Record<string, TableView> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!isRecord(raw)) continue;
    const view: TableView = {};
    if (
      Array.isArray(raw.widths) &&
      raw.widths.length > 0 &&
      raw.widths.every((w) => finite(w) && w > 0)
    ) {
      view.widths = raw.widths as number[];
    }
    if (raw.nowrap === true) view.nowrap = true;
    if (view.widths || view.nowrap) out[key] = view;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Parse a stored session, keeping whatever is well-formed and dropping the
 * rest. A missing, empty, hand-edited or half-written file must never stop
 * the app from starting, so this never throws.
 */
export function parseSession(text: string | null | undefined): Session {
  const session = emptySession();
  if (!text) return session;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return session;
  }
  if (!isRecord(raw) || raw.version !== 1) return session;

  if (isRecord(raw.windows)) {
    for (const [label, value] of Object.entries(raw.windows)) {
      if (!isRecord(value)) continue;
      const folder = typeof value.folder === "string" ? value.folder : null;
      const layout = readLayout(value.layout);
      session.windows[label] = layout ? { folder, layout } : { folder };
    }
  }
  if (isRecord(raw.folders)) {
    for (const [path, value] of Object.entries(raw.folders)) {
      if (!isRecord(value)) continue;
      const layout = readLayout(value.layout);
      if (!layout) continue;
      session.folders[path] = {
        layout,
        usedAt: finite(value.usedAt) ? value.usedAt : 0,
      };
    }
  }
  if (isRecord(raw.files)) {
    for (const [path, value] of Object.entries(raw.files)) {
      if (!isRecord(value)) continue;
      const state: FileState = {
        usedAt: finite(value.usedAt) ? value.usedAt : 0,
      };
      const position = readPosition(value.position);
      if (position) state.position = position;
      const tables = readTables(value.tables);
      if (tables) state.tables = tables;
      if (state.position || state.tables) session.files[path] = state;
    }
  }
  if (Array.isArray(raw.recentFolders)) {
    session.recentFolders = raw.recentFolders
      .filter((p): p is string => typeof p === "string")
      .slice(0, MAX_RECENT_FOLDERS);
  }
  if (isRecord(raw.prefs)) {
    if (typeof raw.prefs.sidebarCollapsed === "boolean") {
      session.prefs.sidebarCollapsed = raw.prefs.sidebarCollapsed;
    }
    if (typeof raw.prefs.outline === "boolean") {
      session.prefs.outline = raw.prefs.outline;
    }
  }
  return session;
}

function mergeRecord<T>(
  base: Record<string, T>,
  patch: Record<string, T | null> | undefined
): Record<string, T> {
  if (!patch) return base;
  const next = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete next[key];
    else next[key] = value;
  }
  return next;
}

/** Keep the `max` most recently used entries. */
function newest<T extends { usedAt: number }>(
  record: Record<string, T>,
  max: number
): Record<string, T> {
  const entries = Object.entries(record);
  if (entries.length <= max) return record;
  entries.sort((a, b) => b[1].usedAt - a[1].usedAt);
  return Object.fromEntries(entries.slice(0, max));
}

/**
 * Merge `patch` into `session` and trim it to size. Pure: returns a new
 * session. Entries the patch doesn't mention are kept as they are, which is
 * what lets several windows share one file without undoing each other.
 */
export function applyPatch(session: Session, patch: SessionPatch): Session {
  let recentFolders = session.recentFolders;
  if (patch.recentFolder) {
    recentFolders = [
      patch.recentFolder,
      ...recentFolders.filter((p) => p !== patch.recentFolder),
    ].slice(0, MAX_RECENT_FOLDERS);
  }
  return {
    version: 1,
    windows: mergeRecord(session.windows, patch.windows),
    folders: newest(mergeRecord(session.folders, patch.folders), MAX_FOLDERS),
    files: newest(mergeRecord(session.files, patch.files), MAX_FILES),
    recentFolders,
    prefs: { ...session.prefs, ...patch.prefs },
  };
}

/** Fold `next` into `pending`, so one write can carry several changes. */
export function mergePatches(
  pending: SessionPatch,
  next: SessionPatch
): SessionPatch {
  const merged: SessionPatch = { ...pending };
  if (next.windows) merged.windows = { ...pending.windows, ...next.windows };
  if (next.folders) merged.folders = { ...pending.folders, ...next.folders };
  if (next.files) merged.files = { ...pending.files, ...next.files };
  if (next.recentFolder) merged.recentFolder = next.recentFolder;
  if (next.prefs) merged.prefs = { ...pending.prefs, ...next.prefs };
  return merged;
}

export function isEmptyPatch(patch: SessionPatch): boolean {
  return Object.keys(patch).length === 0;
}

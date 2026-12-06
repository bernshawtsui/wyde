import {
  mkdir,
  readDir,
  readFile as readBytes,
  readTextFile,
  rename,
  stat,
  watch,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import { appDataDir, join } from "@tauri-apps/api/path";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  decodeTextFile,
  fileKindForPath,
  type DecodedFile,
} from "./lib/fileType";

export type LoadedFile = DecodedFile | { kind: "image" };

export interface FileEntry {
  /** Path relative to the folder root, e.g. `notes/foo.md`. */
  name: string;
  /** Absolute path on disk. */
  path: string;
}

/** Directory names skipped during recursive scans. */
const SKIP_DIRS = new Set(["node_modules", "target", "dist", "build"]);

/**
 * Images stream through Tauri's asset protocol instead of being decoded as
 * UTF-8. Other files are read as raw bytes and classified as text or binary.
 */
export async function loadFile(absPath: string): Promise<LoadedFile> {
  if (fileKindForPath(absPath) === "image") return { kind: "image" };
  const bytes = await readBytes(absPath);
  return decodeTextFile(bytes);
}

export async function writeFile(
  absPath: string,
  contents: string
): Promise<void> {
  await writeTextFile(absPath, contents);
}

/**
 * Recursively walk `absDir` and return every non-hidden file with its `name`
 * set to the path relative to `absDir`. All file types are listed; how each is
 * rendered (markdown, SQL, plain text, or a binary placeholder) is decided at
 * open time. POSIX-only path math — intentional, since this app targets macOS.
 */
export async function listFiles(absDir: string): Promise<FileEntry[]> {
  const files: FileEntry[] = [];
  await walk(absDir, absDir, files);
  files.sort((a, b) => a.name.localeCompare(b.name));
  return files;
}

async function walk(
  absDir: string,
  rootDir: string,
  out: FileEntry[]
): Promise<void> {
  let entries;
  try {
    entries = await readDir(absDir);
  } catch {
    // Unreadable subdirectory — skip without aborting the whole walk.
    return;
  }
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const childAbs = await join(absDir, e.name);
    if (e.isDirectory) {
      if (SKIP_DIRS.has(e.name)) continue;
      await walk(childAbs, rootDir, out);
    } else if (e.isFile) {
      const rel = childAbs.startsWith(rootDir + "/")
        ? childAbs.slice(rootDir.length + 1)
        : e.name;
      out.push({ name: rel, path: childAbs });
    }
  }
}

/**
 * Watch a single file. Tauri's plugin-fs fires multiple events per write on
 * macOS; the 50ms debounce coalesces them to a single callback per save.
 */
export async function watchPath(
  absPath: string,
  onEvent: () => void
): Promise<() => void> {
  const unwatch = await watch(absPath, () => onEvent(), { delayMs: 50 });
  return () => {
    void unwatch();
  };
}

/**
 * Watch a directory recursively. Larger debounce than `watchPath` because
 * folder-level events come in storms (e.g. `git checkout` touches many files
 * at once) and we want one rescan, not many.
 */
export async function watchFolder(
  absDir: string,
  onEvent: () => void
): Promise<() => void> {
  const unwatch = await watch(absDir, () => onEvent(), {
    recursive: true,
    delayMs: 300,
  });
  return () => {
    void unwatch();
  };
}

/** Whether `absPath` is a folder, a file, or neither (missing / unreadable). */
export async function pathKind(
  absPath: string
): Promise<"dir" | "file" | null> {
  try {
    const info = await stat(absPath);
    return info.isDirectory ? "dir" : info.isFile ? "file" : null;
  } catch {
    return null;
  }
}

const STATE_FILE = "state.json";

/**
 * Read wyde's own saved state from the app data directory
 * (`~/Library/Application Support/com.wyde.app/state.json`). Resolves to
 * null when there is none yet.
 */
export async function readStateFile(): Promise<string | null> {
  try {
    return await readTextFile(await join(await appDataDir(), STATE_FILE));
  } catch {
    return null;
  }
}

/**
 * Replace the saved state. Written to a temporary file first and then
 * renamed over the old one, so a crash mid-write can't leave half a file.
 */
export async function writeStateFile(contents: string): Promise<void> {
  const dir = await appDataDir();
  await mkdir(dir, { recursive: true });
  // One temporary file per window, so two windows saving at once don't
  // write into each other's.
  const temp = await join(
    dir,
    `${STATE_FILE}.${getCurrentWebviewWindow().label}.tmp`
  );
  await writeTextFile(temp, contents);
  await rename(temp, await join(dir, STATE_FILE));
}

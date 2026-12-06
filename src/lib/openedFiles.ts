import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/**
 * Files handed to wyde by macOS — a double-click in Finder, "Open With", or
 * a file dropped on the Dock icon. The native side queues their paths (see
 * src-tauri/src/lib.rs) and announces each arrival; whichever window takes
 * the queue opens them.
 */

const OPENED_EVENT = "wyde:opened";

/** Take every queued path, emptying the queue. Never rejects. */
export async function takeOpenedFiles(): Promise<string[]> {
  try {
    const paths = await invoke<unknown>("take_opened_files");
    return Array.isArray(paths)
      ? paths.filter((p): p is string => typeof p === "string")
      : [];
  } catch {
    return [];
  }
}

/** Run `handler` whenever new paths are queued. Resolves to an unsubscribe. */
export async function onFilesOpened(handler: () => void): Promise<() => void> {
  try {
    return await listen(OPENED_EVENT, handler);
  } catch {
    return () => {};
  }
}

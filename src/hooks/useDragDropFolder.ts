import { useEffect } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";

/**
 * Subscribe to native drag-and-drop events for the current window and report
 * the paths of whatever was dropped — folders and files alike; the caller
 * decides what to do with each.
 */
export function useDragDropFolder(onDropped: (paths: string[]) => void): void {
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type !== "drop") return;
        if (event.payload.paths.length > 0) onDropped(event.payload.paths);
      })
      .then((fn) => {
        if (cancelled) {
          fn();
          return;
        }
        unlisten = fn;
      });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [onDropped]);
}

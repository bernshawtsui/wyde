import { useEffect } from "react";

interface Shortcuts {
  onOpenFolder: () => void;
  onNewWindow: () => void;
  onToggleSidebar: () => void;
  onRefresh: () => void;
  onCloseTab: () => void;
  onNextTab: () => void;
  onPrevTab: () => void;
  onFindInPage: () => void;
  onToggleTheme: () => void;
  onOpenFile: () => void;
  onQuickOpen: () => void;
  onToggleOutline: () => void;
  onBack: () => void;
  onForward: () => void;
}

/**
 * Bind document-level ⌘ shortcuts:
 *   ⌘O — open folder
 *   ⌘N — spawn a new empty window
 *   ⌘B — toggle sidebar (Obsidian / VS Code convention)
 *   ⌘R — re-read the current file from disk (manual refresh)
 *   ⌘W — close the active tab
 *   ⌘F — open find-in-page in the focused pane
 *   ⌘⇧] — activate next tab (browser-style)
 *   ⌘⇧[ — activate previous tab
 *   ⌘⇧L — flip between light and dark
 *   ⌥⌘O — open one or more files (no folder needed)
 *   ⌘P — quick-open a file by name
 *   ⌘⇧O — show / hide the document outline
 *   ⌘[ / ⌘] — back / forward through where you've been
 *
 * Each handler preventDefaults so the webview doesn't claim the keystroke.
 */
export function useGlobalShortcuts({
  onOpenFolder,
  onNewWindow,
  onToggleSidebar,
  onRefresh,
  onCloseTab,
  onNextTab,
  onPrevTab,
  onFindInPage,
  onToggleTheme,
  onOpenFile,
  onQuickOpen,
  onToggleOutline,
  onBack,
  onForward,
}: Shortcuts): void {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!e.metaKey) return;
      if (e.altKey) {
        // ⌥ changes the character macOS reports (⌥O is "ø"), so match the
        // physical key instead.
        if (e.code === "KeyO" && !e.shiftKey) {
          e.preventDefault();
          onOpenFile();
        }
        return;
      }
      if (e.shiftKey) {
        // ⌘⇧] / ⌘⇧[ — note: on US layout `]` arrives as `]`, but with shift
        // some browsers report `}` instead. Accept either.
        if (e.key === "]" || e.key === "}") {
          e.preventDefault();
          onNextTab();
          return;
        }
        if (e.key === "[" || e.key === "{") {
          e.preventDefault();
          onPrevTab();
          return;
        }
        if (e.key === "L" || e.key === "l") {
          e.preventDefault();
          onToggleTheme();
          return;
        }
        if (e.key === "O" || e.key === "o") {
          e.preventDefault();
          onToggleOutline();
          return;
        }
        return;
      }
      if (e.key === "o") {
        e.preventDefault();
        onOpenFolder();
      } else if (e.key === "n") {
        e.preventDefault();
        onNewWindow();
      } else if (e.key === "b") {
        e.preventDefault();
        onToggleSidebar();
      } else if (e.key === "r") {
        e.preventDefault();
        onRefresh();
      } else if (e.key === "w") {
        e.preventDefault();
        onCloseTab();
      } else if (e.key === "f") {
        e.preventDefault();
        onFindInPage();
      } else if (e.key === "p") {
        e.preventDefault();
        onQuickOpen();
      } else if (e.key === "[") {
        e.preventDefault();
        onBack();
      } else if (e.key === "]") {
        e.preventDefault();
        onForward();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    onOpenFolder,
    onNewWindow,
    onToggleSidebar,
    onRefresh,
    onCloseTab,
    onNextTab,
    onPrevTab,
    onFindInPage,
    onToggleTheme,
    onOpenFile,
    onQuickOpen,
    onToggleOutline,
    onBack,
    onForward,
  ]);
}

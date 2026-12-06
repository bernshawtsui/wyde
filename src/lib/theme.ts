import { useSyncExternalStore } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

/** What the user asked for. `system` follows the macOS appearance. */
export type ThemePreference = "system" | "light" | "dark";
/** What is actually shown. */
export type Theme = "light" | "dark";

/**
 * Shared by every wyde window and kept across launches. `index.html` reads
 * the same key before first paint so a dark window never flashes white.
 */
export const THEME_STORAGE_KEY = "wyde.theme";

const DARK_QUERY = "(prefers-color-scheme: dark)";
const listeners = new Set<() => void>();
let preference: ThemePreference = readStoredPreference();

function readStoredPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    return "system";
  }
}

function systemTheme(): Theme {
  try {
    return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function getThemePreference(): ThemePreference {
  return preference;
}

export function getEffectiveTheme(): Theme {
  return preference === "system" ? systemTheme() : preference;
}

/**
 * Ask macOS to draw the window chrome (title bar, native menus) to match.
 * Best effort: the document itself is themed by `data-theme` regardless.
 */
function syncNativeTheme(): void {
  try {
    void getCurrentWindow()
      .setTheme(preference === "system" ? null : preference)
      .catch(() => {});
  } catch {
    // Not running inside Tauri (tests, plain browser).
  }
}

/** Stamp the theme on <html>; every themed rule in styles.css keys off it. */
function apply(): void {
  document.documentElement.dataset.theme = getEffectiveTheme();
  for (const listener of listeners) listener();
}

export function setThemePreference(next: ThemePreference): void {
  preference = next;
  try {
    if (next === "system") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Storage unavailable: the choice still holds for this session.
  }
  apply();
  syncNativeTheme();
}

/** Flip between light and dark, starting from whatever is showing now. */
export function toggleTheme(): void {
  setThemePreference(getEffectiveTheme() === "dark" ? "light" : "dark");
}

/** Pick up a choice made in another wyde window. */
function adoptStoredPreference(): void {
  const stored = readStoredPreference();
  if (stored === preference) return;
  preference = stored;
  apply();
}

/**
 * Apply the saved theme and keep it current. Call once at startup. Returns
 * a cleanup function (used by tests).
 */
export function initTheme(): () => void {
  preference = readStoredPreference();
  apply();
  syncNativeTheme();

  const onSystemChange = () => apply();
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === THEME_STORAGE_KEY) adoptStoredPreference();
  };
  let media: MediaQueryList | null = null;
  try {
    media = window.matchMedia(DARK_QUERY);
    media.addEventListener("change", onSystemChange);
  } catch {
    media = null;
  }
  window.addEventListener("storage", onStorage);
  // Storage events aren't guaranteed between native windows; focus is.
  window.addEventListener("focus", adoptStoredPreference);
  return () => {
    media?.removeEventListener("change", onSystemChange);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("focus", adoptStoredPreference);
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, getThemePreference);
}

export function useEffectiveTheme(): Theme {
  return useSyncExternalStore(subscribe, getEffectiveTheme);
}

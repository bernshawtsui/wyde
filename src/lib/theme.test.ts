import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  THEME_STORAGE_KEY,
  getEffectiveTheme,
  getThemePreference,
  initTheme,
  setThemePreference,
  toggleTheme,
  useEffectiveTheme,
  useThemePreference,
} from "./theme";

const native = vi.hoisted(() => ({ setTheme: vi.fn() }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ setTheme: native.setTheme }),
}));

let systemDark = false;
let mediaListeners: Array<() => void> = [];
let cleanup: () => void = () => {};

function setSystemDark(dark: boolean) {
  systemDark = dark;
  act(() => mediaListeners.forEach((listener) => listener()));
}

function start() {
  cleanup();
  cleanup = initTheme();
}

const shown = () => document.documentElement.dataset.theme;

beforeEach(() => {
  systemDark = false;
  mediaListeners = [];
  localStorage.clear();
  native.setTheme.mockReset().mockResolvedValue(undefined);
  vi.spyOn(window, "matchMedia").mockImplementation(
    () =>
      ({
        get matches() {
          return systemDark;
        },
        addEventListener: (_type: string, listener: () => void) => {
          mediaListeners.push(listener);
        },
        removeEventListener: (_type: string, listener: () => void) => {
          mediaListeners = mediaListeners.filter((l) => l !== listener);
        },
      }) as unknown as MediaQueryList
  );
});

afterEach(() => {
  cleanup();
  cleanup = () => {};
  vi.restoreAllMocks();
});

describe("theme", () => {
  it("follows the system appearance until the user chooses", () => {
    start();
    expect(getThemePreference()).toBe("system");
    expect(shown()).toBe("light");
    setSystemDark(true);
    expect(shown()).toBe("dark");
    expect(native.setTheme).toHaveBeenLastCalledWith(null);
  });

  it("an explicit choice overrides the system and is remembered", () => {
    systemDark = true;
    start();
    setThemePreference("light");
    expect(shown()).toBe("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(native.setTheme).toHaveBeenLastCalledWith("light");
    // The system flipping again changes nothing while a choice is pinned.
    setSystemDark(false);
    setSystemDark(true);
    expect(shown()).toBe("light");
    // A fresh launch restores it.
    start();
    expect(getThemePreference()).toBe("light");
    expect(shown()).toBe("light");
  });

  it("going back to Auto forgets the choice and follows the system again", () => {
    systemDark = true;
    start();
    setThemePreference("light");
    setThemePreference("system");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(shown()).toBe("dark");
    expect(native.setTheme).toHaveBeenLastCalledWith(null);
  });

  it("toggle flips whatever is showing, whichever way it got there", () => {
    systemDark = true;
    start();
    toggleTheme();
    expect(getThemePreference()).toBe("light");
    toggleTheme();
    expect(getThemePreference()).toBe("dark");
    expect(getEffectiveTheme()).toBe("dark");
  });

  it("ignores junk in storage", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "sepia");
    start();
    expect(getThemePreference()).toBe("system");
  });

  it("adopts a choice made in another window", () => {
    start();
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", { key: THEME_STORAGE_KEY })
      );
    });
    expect(shown()).toBe("dark");
    localStorage.removeItem(THEME_STORAGE_KEY);
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(getThemePreference()).toBe("system");
    expect(shown()).toBe("light");
  });

  it("still themes the document when the native window call fails", () => {
    native.setTheme.mockRejectedValue(new Error("not allowed"));
    start();
    expect(() => setThemePreference("dark")).not.toThrow();
    expect(shown()).toBe("dark");
  });

  it("re-renders subscribed components on every change", () => {
    start();
    const { result } = renderHook(() => ({
      preference: useThemePreference(),
      theme: useEffectiveTheme(),
    }));
    expect(result.current).toEqual({ preference: "system", theme: "light" });
    act(() => setThemePreference("dark"));
    expect(result.current).toEqual({ preference: "dark", theme: "dark" });
    act(() => setThemePreference("system"));
    setSystemDark(true);
    expect(result.current).toEqual({ preference: "system", theme: "dark" });
  });
});

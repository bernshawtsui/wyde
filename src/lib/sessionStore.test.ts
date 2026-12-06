import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const disk = vi.hoisted(() => ({
  text: null as string | null,
  readStateFile: vi.fn(),
  writeStateFile: vi.fn(),
}));

vi.mock("../fs", () => ({
  readStateFile: disk.readStateFile,
  writeStateFile: disk.writeStateFile,
}));

import { createSessionStore } from "./sessionStore";
import { parseSession } from "./session";

const saved = () => parseSession(disk.text);

beforeEach(() => {
  vi.useFakeTimers();
  disk.text = null;
  disk.readStateFile.mockReset().mockImplementation(async () => disk.text);
  disk.writeStateFile.mockReset().mockImplementation(async (text: string) => {
    disk.text = text;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("createSessionStore", () => {
  it("loads what is on disk, and an unreadable file as empty", async () => {
    disk.text = JSON.stringify({ version: 1, recentFolders: ["/docs"] });
    const store = createSessionStore();
    expect((await store.load()).recentFolders).toEqual(["/docs"]);

    disk.readStateFile.mockRejectedValueOnce(new Error("denied"));
    expect((await createSessionStore().load()).recentFolders).toEqual([]);
  });

  it("gathers quick changes into one write", async () => {
    const store = createSessionStore();
    await store.load();
    store.update({ prefs: { outline: true } });
    store.update({ recentFolder: "/docs" });
    store.update({ windows: { main: { folder: "/docs" } } });
    expect(disk.writeStateFile).not.toHaveBeenCalled();
    // Readable straight away, before anything is written.
    expect(store.current().prefs.outline).toBe(true);

    await vi.advanceTimersByTimeAsync(1000);
    expect(disk.writeStateFile).toHaveBeenCalledTimes(1);
    expect(saved().prefs).toEqual({ outline: true });
    expect(saved().recentFolders).toEqual(["/docs"]);
    expect(saved().windows).toEqual({ main: { folder: "/docs" } });
  });

  it("flush writes immediately and does nothing when there is nothing new", async () => {
    const store = createSessionStore();
    await store.load();
    await store.flush();
    expect(disk.writeStateFile).not.toHaveBeenCalled();

    store.update({ prefs: { sidebarCollapsed: true } });
    await store.flush();
    expect(disk.writeStateFile).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(disk.writeStateFile).toHaveBeenCalledTimes(1);
  });

  it("keeps what another window saved in the meantime", async () => {
    const mine = createSessionStore();
    const theirs = createSessionStore();
    await mine.load();
    await theirs.load();

    theirs.update({
      windows: { other: { folder: "/b" } },
      files: { "/b/x.md": { usedAt: 1, position: { block: 4, frac: 0 } } },
    });
    await theirs.flush();
    mine.update({
      windows: { main: { folder: "/a" } },
      files: { "/a/y.md": { usedAt: 2, tables: { k: { nowrap: true } } } },
    });
    await mine.flush();

    expect(saved().windows).toEqual({
      other: { folder: "/b" },
      main: { folder: "/a" },
    });
    expect(Object.keys(saved().files).sort()).toEqual(["/a/y.md", "/b/x.md"]);
    // …and this window now knows about it too.
    expect(mine.current().windows.other).toEqual({ folder: "/b" });
  });

  it("removes only its own window entry", async () => {
    disk.text = JSON.stringify({
      version: 1,
      windows: { main: { folder: "/a" }, "w-2": { folder: "/b" } },
    });
    const store = createSessionStore();
    await store.load();
    store.update({ windows: { "w-2": null } });
    await store.flush();
    expect(saved().windows).toEqual({ main: { folder: "/a" } });
  });

  it("survives a failed write and saves the next change", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = createSessionStore();
    await store.load();
    disk.writeStateFile.mockRejectedValueOnce(new Error("disk full"));
    store.update({ prefs: { outline: true } });
    await expect(store.flush()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    expect(disk.text).toBeNull();

    store.update({ recentFolder: "/docs" });
    await store.flush();
    expect(saved().recentFolders).toEqual(["/docs"]);
  });

  it("does not lose changes made while a write is in progress", async () => {
    const store = createSessionStore();
    await store.load();
    let release = () => {};
    disk.writeStateFile.mockImplementationOnce(
      (text: string) =>
        new Promise<void>((resolve) => {
          release = () => {
            disk.text = text;
            resolve();
          };
        })
    );
    store.update({ prefs: { outline: true } });
    const first = store.flush();
    await vi.advanceTimersByTimeAsync(0);
    store.update({ recentFolder: "/late" });
    release();
    await first;
    expect(store.current().recentFolders).toEqual(["/late"]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(saved().recentFolders).toEqual(["/late"]);
    expect(saved().prefs).toEqual({ outline: true });
  });
});

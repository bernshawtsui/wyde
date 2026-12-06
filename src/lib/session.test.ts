import { describe, expect, it } from "vitest";
import {
  MAX_FILES,
  MAX_FOLDERS,
  MAX_RECENT_FOLDERS,
  applyPatch,
  emptySession,
  isEmptyPatch,
  mergePatches,
  parseSession,
  type Layout,
  type Session,
} from "./session";

const layout = (tabs: string[], active = 0): Layout => ({
  panes: [{ tabs, active }],
  focused: 0,
  splitRatio: 0.5,
});

describe("parseSession", () => {
  it("reads a missing, empty or unreadable file as an empty session", () => {
    expect(parseSession(null)).toEqual(emptySession());
    expect(parseSession("")).toEqual(emptySession());
    expect(parseSession("{ not json")).toEqual(emptySession());
    expect(parseSession("[1, 2]")).toEqual(emptySession());
    expect(parseSession('"text"')).toEqual(emptySession());
  });

  it("ignores a file written by a different version", () => {
    expect(parseSession(JSON.stringify({ version: 2, prefs: {} }))).toEqual(
      emptySession()
    );
  });

  it("round-trips a full session", () => {
    const session: Session = {
      version: 1,
      windows: {
        main: { folder: "/docs" },
        "w-1": { folder: null, layout: layout(["/x/a.md"]) },
      },
      folders: { "/docs": { layout: layout(["/docs/a.md"], 0), usedAt: 5 } },
      files: {
        "/docs/a.md": {
          usedAt: 7,
          position: { block: 3, frac: 0.25 },
          tables: { "abc-0": { widths: [80, 120], nowrap: true } },
        },
      },
      recentFolders: ["/docs", "/other"],
      prefs: { sidebarCollapsed: true, outline: false },
    };
    expect(parseSession(JSON.stringify(session))).toEqual(session);
  });

  it("keeps the well-formed parts of a damaged file", () => {
    const parsed = parseSession(
      JSON.stringify({
        version: 1,
        windows: { main: { folder: 42 }, bad: "nope" },
        folders: {
          "/ok": { layout: layout(["/ok/a.md"]) },
          "/no-layout": { usedAt: 3 },
        },
        files: {
          "/a.md": { position: { block: "x", frac: 0 }, tables: [] },
          "/b.md": { position: { block: 2.9, frac: 7 } },
          "/c.md": {
            tables: {
              good: { widths: [10, 20] },
              zero: { widths: [10, 0] },
              empty: { widths: [] },
              off: { nowrap: false },
            },
          },
        },
        recentFolders: ["/a", 3, null, "/b"],
        prefs: { sidebarCollapsed: "yes", outline: true },
      })
    );
    expect(parsed.windows).toEqual({ main: { folder: null } });
    expect(Object.keys(parsed.folders)).toEqual(["/ok"]);
    expect(parsed.folders["/ok"].usedAt).toBe(0);
    // Nothing usable in /a.md, so no entry at all.
    expect(Object.keys(parsed.files).sort()).toEqual(["/b.md", "/c.md"]);
    expect(parsed.files["/b.md"].position).toEqual({ block: 2, frac: 1 });
    expect(parsed.files["/c.md"].tables).toEqual({
      good: { widths: [10, 20] },
    });
    expect(parsed.recentFolders).toEqual(["/a", "/b"]);
    expect(parsed.prefs).toEqual({ outline: true });
  });

  it("keeps a position in the space above a block", () => {
    const parsed = parseSession(
      JSON.stringify({
        version: 1,
        files: { "/a.md": { position: { block: 4, frac: -0.5 } } },
      })
    );
    expect(parsed.files["/a.md"].position).toEqual({ block: 4, frac: -0.5 });
  });

  it("never restores more than two panes", () => {
    const parsed = parseSession(
      JSON.stringify({
        version: 1,
        windows: {
          main: {
            folder: null,
            layout: {
              panes: [
                { tabs: ["/1.md"] },
                { tabs: ["/2.md", 9] },
                { tabs: ["/3.md"] },
                "junk",
              ],
            },
          },
        },
      })
    );
    expect(parsed.windows.main.layout).toEqual({
      panes: [
        { tabs: ["/1.md"], active: 0 },
        { tabs: ["/2.md"], active: 0 },
      ],
      focused: 0,
      splitRatio: 0.5,
    });
  });
});

describe("applyPatch", () => {
  it("merges entries and leaves the rest alone", () => {
    const base: Session = {
      ...emptySession(),
      windows: { main: { folder: "/a" }, other: { folder: "/b" } },
      files: { "/a/x.md": { usedAt: 1, position: { block: 1, frac: 0 } } },
      prefs: { sidebarCollapsed: true },
    };
    const next = applyPatch(base, {
      windows: { main: { folder: "/c" } },
      files: { "/a/y.md": { usedAt: 2, tables: { k: { nowrap: true } } } },
      prefs: { outline: true },
    });
    expect(next.windows).toEqual({
      main: { folder: "/c" },
      other: { folder: "/b" },
    });
    expect(Object.keys(next.files).sort()).toEqual(["/a/x.md", "/a/y.md"]);
    expect(next.prefs).toEqual({ sidebarCollapsed: true, outline: true });
    // Pure: the input is untouched.
    expect(base.windows.main.folder).toBe("/a");
    expect(Object.keys(base.files)).toEqual(["/a/x.md"]);
  });

  it("deletes entries patched with null", () => {
    const base: Session = {
      ...emptySession(),
      windows: { main: { folder: "/a" }, gone: { folder: "/b" } },
      files: { "/x.md": { usedAt: 1, position: { block: 1, frac: 0 } } },
    };
    const next = applyPatch(base, {
      windows: { gone: null },
      files: { "/x.md": null },
    });
    expect(next.windows).toEqual({ main: { folder: "/a" } });
    expect(next.files).toEqual({});
  });

  it("moves a folder to the front of the recent list without repeating it", () => {
    let session = emptySession();
    for (const folder of ["/a", "/b", "/c", "/a"]) {
      session = applyPatch(session, { recentFolder: folder });
    }
    expect(session.recentFolders).toEqual(["/a", "/c", "/b"]);
  });

  it("caps the recent list", () => {
    let session = emptySession();
    for (let i = 0; i < MAX_RECENT_FOLDERS + 5; i++) {
      session = applyPatch(session, { recentFolder: `/f${i}` });
    }
    expect(session.recentFolders).toHaveLength(MAX_RECENT_FOLDERS);
    expect(session.recentFolders[0]).toBe(`/f${MAX_RECENT_FOLDERS + 4}`);
  });

  it("drops the least recently used files and folders past the limit", () => {
    const files: Session["files"] = {};
    for (let i = 0; i < MAX_FILES + 20; i++) {
      files[`/f${i}.md`] = { usedAt: i, position: { block: 1, frac: 0 } };
    }
    const folders: Session["folders"] = {};
    for (let i = 0; i < MAX_FOLDERS + 3; i++) {
      folders[`/d${i}`] = { usedAt: 1000 - i, layout: layout([]) };
    }
    const next = applyPatch(emptySession(), { files, folders });
    expect(Object.keys(next.files)).toHaveLength(MAX_FILES);
    expect(next.files["/f0.md"]).toBeUndefined();
    expect(next.files["/f19.md"]).toBeUndefined();
    expect(next.files["/f20.md"]).toBeDefined();
    expect(Object.keys(next.folders)).toHaveLength(MAX_FOLDERS);
    expect(next.folders["/d0"]).toBeDefined();
    expect(next.folders[`/d${MAX_FOLDERS + 2}`]).toBeUndefined();
  });
});

describe("mergePatches", () => {
  it("is empty only when nothing was changed", () => {
    expect(isEmptyPatch({})).toBe(true);
    expect(isEmptyPatch({ prefs: { outline: true } })).toBe(false);
    expect(isEmptyPatch(mergePatches({}, {}))).toBe(true);
  });

  it("applies as the two patches would one after the other", () => {
    const first = {
      windows: { main: { folder: "/a" }, w2: { folder: "/b" } },
      files: { "/x.md": { usedAt: 1, position: { block: 1, frac: 0 } } },
      recentFolder: "/a",
      prefs: { outline: true, sidebarCollapsed: true },
    };
    const second = {
      windows: { w2: null },
      files: { "/x.md": { usedAt: 2, position: { block: 9, frac: 0.5 } } },
      recentFolder: "/b",
      prefs: { outline: false },
    };
    const base = applyPatch(emptySession(), { recentFolder: "/z" });
    const merged = applyPatch(base, mergePatches(first, second));
    const stepwise = applyPatch(applyPatch(base, first), second);
    expect(merged.windows).toEqual(stepwise.windows);
    expect(merged.files).toEqual(stepwise.files);
    expect(merged.prefs).toEqual(stepwise.prefs);
    expect(merged.recentFolders[0]).toBe("/b");
  });

  it("keeps the pending patch's parts the next one doesn't mention", () => {
    const merged = mergePatches(
      { folders: { "/a": { usedAt: 1, layout: layout(["/a/x.md"]) } } },
      { prefs: { outline: true } }
    );
    expect(Object.keys(merged.folders ?? {})).toEqual(["/a"]);
    expect(merged.prefs).toEqual({ outline: true });
  });
});

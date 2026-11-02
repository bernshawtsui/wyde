import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadFile } from "./fs";

const { readBytes } = vi.hoisted(() => ({ readBytes: vi.fn() }));

vi.mock("@tauri-apps/plugin-fs", () => ({
  readFile: readBytes,
  readDir: vi.fn(),
  watch: vi.fn(),
  writeTextFile: vi.fn(),
}));
vi.mock("@tauri-apps/api/path", () => ({ join: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

describe("loadFile", () => {
  it.each(["photo.png", "photo.JPG", "animation.gif", "diagram.svg"])(
    "loads %s as an image without reading and decoding its bytes",
    async (name) => {
      expect(await loadFile(`/notes/${name}`)).toEqual({ kind: "image" });
      expect(readBytes).not.toHaveBeenCalled();
    }
  );

  it("still preserves Markdown source exactly", async () => {
    const source = "\uFEFF# Notes\r\n\r\n![Photo](photo.png)\r\n";
    readBytes.mockResolvedValueOnce(new TextEncoder().encode(source));
    expect(await loadFile("/notes/readme.md")).toEqual({
      kind: "text",
      text: source,
    });
  });

  it("still shows a placeholder for unsupported binary files", async () => {
    readBytes.mockResolvedValueOnce(new Uint8Array([0xff, 0x00, 0xfe]));
    expect(await loadFile("/notes/archive.zip")).toEqual({ kind: "binary" });
  });
});

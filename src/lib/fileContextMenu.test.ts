import { beforeEach, describe, expect, it, vi } from "vitest";
import capabilities from "../../src-tauri/capabilities/default.json";
import { showFileContextMenu } from "./fileContextMenu";

const native = vi.hoisted(() => ({
  newMenu: vi.fn(),
  popup: vi.fn(),
  close: vi.fn(),
}));

vi.mock("@tauri-apps/api/menu", () => ({
  Menu: { new: native.newMenu },
}));

beforeEach(() => {
  vi.clearAllMocks();
  native.newMenu.mockReset().mockResolvedValue({
    popup: native.popup,
    close: native.close,
  });
  native.popup.mockReset().mockResolvedValue(undefined);
  native.close.mockReset().mockResolvedValue(undefined);
});

describe("showFileContextMenu", () => {
  it("offers a Finder action for the original path, without URL encoding it", async () => {
    const path = "/notes/project #1/100% complete.md";
    const onReveal = vi.fn();
    const onOpenDefault = vi.fn();
    await showFileContextMenu(path, onReveal, onOpenDefault);
    const options = native.newMenu.mock.calls[0][0];
    expect(options.items).toHaveLength(2);
    expect(options.items[0].text).toBe("Reveal in Finder");
    expect(native.popup).toHaveBeenCalledOnce();
    expect(onReveal).not.toHaveBeenCalled();
    options.items[0].action();
    expect(onReveal).toHaveBeenCalledWith(path);
    expect(onOpenDefault).not.toHaveBeenCalled();
  });

  it("offers default-app opening for the same original file", async () => {
    const path = "/notes/project #1/100% complete.md";
    const onReveal = vi.fn();
    const onOpenDefault = vi.fn();
    await showFileContextMenu(path, onReveal, onOpenDefault);
    const item = native.newMenu.mock.calls[0][0].items[1];
    expect(item.text).toBe("Open with Default App");
    expect(onOpenDefault).not.toHaveBeenCalled();
    item.action();
    expect(onOpenDefault).toHaveBeenCalledWith(path);
    expect(onReveal).not.toHaveBeenCalled();
  });

  it("permits local paths with the default app without arbitrary app overrides", () => {
    const permission = capabilities.permissions.find(
      (entry) =>
        typeof entry !== "string" &&
        entry.identifier === "opener:allow-open-path"
    );
    expect(permission).toEqual({
      identifier: "opener:allow-open-path",
      allow: [{ path: "**" }],
    });
  });

  it("releases a dismissed menu without opening or revealing a file", async () => {
    const onReveal = vi.fn();
    const onOpenDefault = vi.fn();
    await showFileContextMenu("/notes/file.md", onReveal, onOpenDefault);
    expect(native.close).toHaveBeenCalledOnce();
    expect(onReveal).not.toHaveBeenCalled();
    expect(onOpenDefault).not.toHaveBeenCalled();
  });

  it("keeps the menu alive until the popup is dismissed", async () => {
    let dismiss!: () => void;
    native.popup.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          dismiss = resolve;
        })
    );
    const pending = showFileContextMenu("/notes/file.md", vi.fn(), vi.fn());
    await vi.waitFor(() => expect(native.popup).toHaveBeenCalledOnce());
    expect(native.close).not.toHaveBeenCalled();
    dismiss();
    await pending;
    expect(native.close).toHaveBeenCalledOnce();
  });

  it("releases the menu and propagates popup failures", async () => {
    const error = new Error("popup failed");
    native.popup.mockRejectedValue(error);
    await expect(
      showFileContextMenu("/notes/file.md", vi.fn(), vi.fn())
    ).rejects.toBe(error);
    expect(native.close).toHaveBeenCalledOnce();
  });

  it("propagates creation failures without trying to use a nonexistent menu", async () => {
    const error = new Error("menu permission denied");
    native.newMenu.mockRejectedValue(error);
    await expect(
      showFileContextMenu("/notes/file.md", vi.fn(), vi.fn())
    ).rejects.toBe(error);
    expect(native.popup).not.toHaveBeenCalled();
    expect(native.close).not.toHaveBeenCalled();
  });
});

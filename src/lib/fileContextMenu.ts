import { Menu } from "@tauri-apps/api/menu";

export async function showFileContextMenu(
  path: string,
  onReveal: (path: string) => void,
  onOpenDefault: (path: string) => void
): Promise<void> {
  const menu = await Menu.new({
    items: [
      { text: "Reveal in Finder", action: () => onReveal(path) },
      { text: "Open with Default App", action: () => onOpenDefault(path) },
    ],
  });
  try {
    await menu.popup();
  } finally {
    // On macOS popup resolves after dismissal; release the temporary menu.
    await menu.close();
  }
}

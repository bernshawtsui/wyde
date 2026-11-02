import { fileUrlForPath, pathForFileUrl } from "./fileUrl";

export type ImageSource =
  | { kind: "local"; path: string; suffix: string }
  | { kind: "url"; url: string };

const IMAGE_DATA_URL =
  /^data:image\/(?:avif|bmp|gif|jpeg|png|svg\+xml|vnd\.microsoft\.icon|webp|x-icon)[;,]/i;

/** Resolve local images against the document, not the webview's URL. */
export function resolveImageSource(
  src: string | undefined,
  documentPath: string
): ImageSource | null {
  const source = src?.trim();
  if (!source) return null;
  if (/^data:/i.test(source)) {
    return IMAGE_DATA_URL.test(source) && source.includes(",")
      ? { kind: "url", url: source }
      : null;
  }

  try {
    // Encode the base path so spaces, #, and % in the document's own name
    // aren't interpreted as URL syntax. URL handles relative ../ segments.
    const base = fileUrlForPath(documentPath);
    const url = new URL(
      source.startsWith("//") ? `https:${source}` : source,
      base
    );
    if (url.protocol === "http:" || url.protocol === "https:") {
      return { kind: "url", url: url.href };
    }
    const path = pathForFileUrl(url);
    if (path === null) return null;
    return { kind: "local", path, suffix: url.search + url.hash };
  } catch {
    return null;
  }
}

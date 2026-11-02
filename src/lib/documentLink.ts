import { fileUrlForPath, pathForFileUrl } from "./fileUrl";

export type DocumentLinkTarget =
  | { kind: "local"; path: string; href: string; hash?: string }
  | { kind: "external"; href: string };

const EXTERNAL_PROTOCOLS = new Set([
  "http:",
  "https:",
  "mailto:",
  "irc:",
  "ircs:",
  "xmpp:",
]);

/** Resolve file links from the containing document, never the webview URL. */
export function resolveDocumentLink(
  href: string | undefined,
  documentPath: string
): DocumentLinkTarget | null {
  const source = href?.trim();
  if (!source) return null;

  try {
    const url = new URL(
      source.startsWith("//") ? `https:${source}` : source,
      fileUrlForPath(documentPath)
    );
    if (EXTERNAL_PROTOCOLS.has(url.protocol)) {
      return { kind: "external", href: url.href };
    }

    const path = pathForFileUrl(url);
    if (path === null) return null;
    // An explicit trailing # means "top"; no fragment preserves tab scroll.
    const hash = source.includes("#") ? url.hash || "#" : undefined;
    return {
      kind: "local",
      path,
      href: fileUrlForPath(path) + url.search + (hash ?? ""),
      ...(hash === undefined ? {} : { hash }),
    };
  } catch {
    return null;
  }
}

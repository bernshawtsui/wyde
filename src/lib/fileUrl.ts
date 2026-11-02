export function fileUrlForPath(path: string): string {
  return `file://${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** Decode a local file URL without treating a literal % as a broken escape. */
export function pathForFileUrl(url: URL): string | null {
  if (url.protocol !== "file:" || url.hostname) return null;
  try {
    const path = decodeURIComponent(
      url.pathname.replace(/%(?![\da-f]{2})/gi, "%25")
    );
    return path.includes("\0") ? null : path;
  } catch {
    return null;
  }
}

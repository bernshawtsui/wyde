import { useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { fileUrlForPath } from "./lib/fileUrl";
import { resolveImageSource } from "./lib/imageSource";

interface DocumentImageProps {
  documentPath: string;
  src?: string;
  alt?: string;
  title?: string;
  width?: number | string;
  height?: number | string;
  revision?: number;
}

function ImageError({ alt }: { alt: string }) {
  return (
    <span
      className="image-error"
      role="img"
      aria-label={alt || "Unavailable image"}
    >
      {alt && <strong>{alt}</strong>}
      <span>Image could not be loaded.</span>
    </span>
  );
}

function ImageResource({
  src,
  alt,
  ...props
}: Omit<DocumentImageProps, "documentPath" | "revision" | "src" | "alt"> & {
  src: string;
  alt: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return <ImageError alt={alt} />;
  return (
    <img
      {...props}
      className="document-image"
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}

export function DocumentImage({
  documentPath,
  src,
  alt = "",
  revision = 0,
  ...props
}: DocumentImageProps) {
  const resolved = resolveImageSource(src, documentPath);
  if (!resolved) return <ImageError alt={alt} />;

  let url = resolved.kind === "url" ? resolved.url : "";
  if (resolved.kind === "local") {
    const asset = new URL(convertFileSrc(resolved.path) + resolved.suffix);
    // A file watcher refresh must bypass the webview's cached image bytes.
    asset.searchParams.set("wyde_revision", String(revision));
    url = asset.href;
  }
  return <ImageResource key={url} {...props} src={url} alt={alt} />;
}

export function ImageView({
  path,
  revision,
}: {
  path: string;
  revision?: number;
}) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return (
    <figure className="image-preview">
      <DocumentImage
        documentPath={path}
        src={fileUrlForPath(path)}
        alt={name}
        revision={revision}
      />
      <figcaption>{name}</figcaption>
    </figure>
  );
}

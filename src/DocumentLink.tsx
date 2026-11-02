import type { AnchorHTMLAttributes, MouseEvent } from "react";
import { resolveDocumentLink } from "./lib/documentLink";

interface DocumentLinkProps extends Omit<
  AnchorHTMLAttributes<HTMLAnchorElement>,
  "href" | "onClick" | "onAuxClick" | "onDoubleClick"
> {
  documentPath: string;
  href?: string;
  onOpenFile: (path: string, hash?: string) => void;
  onOpenUrl: (url: string) => void;
}

export function DocumentLink({
  documentPath,
  href,
  onOpenFile,
  onOpenUrl,
  children,
  ...rest
}: DocumentLinkProps) {
  const target = resolveDocumentLink(href, documentPath);

  function handleClick(e: MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    if (!target) return;
    if (target.kind === "local") {
      e.stopPropagation();
      onOpenFile(target.path, target.hash);
    } else if (e.metaKey || e.ctrlKey) {
      e.stopPropagation();
      onOpenUrl(target.href);
    }
  }

  return (
    <a
      {...rest}
      href={target?.href}
      onClick={handleClick}
      onAuxClick={(e) => e.preventDefault()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {children}
    </a>
  );
}

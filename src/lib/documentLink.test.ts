import { describe, expect, it } from "vitest";
import { resolveDocumentLink } from "./documentLink";

const documentPath = "/notes/project/readme.md";

describe("resolveDocumentLink", () => {
  it.each([
    [
      "design/multi-recharge-conversion.md",
      "/notes/project/design/multi-recharge-conversion.md",
    ],
    ["./design/spec.md", "/notes/project/design/spec.md"],
    ["../spec.md", "/notes/spec.md"],
    ["../design/../spec.md", "/notes/spec.md"],
    ["/notes/spec.md", "/notes/spec.md"],
    ["file:///notes/spec.md", "/notes/spec.md"],
    ["file://localhost/notes/spec.md", "/notes/spec.md"],
    ["assets/photo.png", "/notes/project/assets/photo.png"],
  ])("resolves %s to a local file", (href, path) => {
    expect(resolveDocumentLink(href, documentPath)).toEqual({
      kind: "local",
      path,
      href: `file://${path}`,
    });
  });

  it("decodes filenames while keeping the rendered file URL encoded", () => {
    expect(
      resolveDocumentLink("design/my%20%231%20100%25.md", documentPath)
    ).toEqual({
      kind: "local",
      path: "/notes/project/design/my #1 100%.md",
      href: "file:///notes/project/design/my%20%231%20100%25.md",
    });
    expect(resolveDocumentLink("100%.md", documentPath)).toEqual({
      kind: "local",
      path: "/notes/project/100%.md",
      href: "file:///notes/project/100%25.md",
    });
  });

  it("encodes the document's own special characters before resolving paths", () => {
    expect(
      resolveDocumentLink("other.md", "/notes/project #1/100% complete.md")
    ).toEqual({
      kind: "local",
      path: "/notes/project #1/other.md",
      href: "file:///notes/project%20%231/other.md",
    });
  });

  it("separates query strings and section fragments from the filesystem path", () => {
    expect(
      resolveDocumentLink("other.md?v=1#design-details", documentPath)
    ).toEqual({
      kind: "local",
      path: "/notes/project/other.md",
      href: "file:///notes/project/other.md?v=1#design-details",
      hash: "#design-details",
    });
  });

  it.each(["#design-details", "#", "#%E8%AE%BE%E8%AE%A1"])(
    "resolves the in-page fragment %s to the current file",
    (hash) => {
      expect(resolveDocumentLink(hash, documentPath)).toEqual({
        kind: "local",
        path: documentPath,
        href: `file://${documentPath}${hash}`,
        hash,
      });
    }
  );

  it("retains an explicit top fragment on another file", () => {
    expect(resolveDocumentLink("other.md#", documentPath)).toEqual({
      kind: "local",
      path: "/notes/project/other.md",
      href: "file:///notes/project/other.md#",
      hash: "#",
    });
  });

  it.each([
    "https://example.com/docs#details",
    "http://localhost:5173/design/spec.md",
    "mailto:hi@example.com",
    "irc://example.com/channel",
    "ircs://example.com/channel",
    "xmpp:hi@example.com",
  ])("keeps the explicitly external URL %s external", (href) => {
    expect(resolveDocumentLink(href, documentPath)).toEqual({
      kind: "external",
      href,
    });
  });

  it("uses HTTPS for protocol-relative external URLs", () => {
    expect(resolveDocumentLink("//example.com/docs", documentPath)).toEqual({
      kind: "external",
      href: "https://example.com/docs",
    });
  });

  it.each([
    undefined,
    "",
    "  ",
    "javascript:alert(1)",
    "Java\nScript:alert(1)",
    "vbscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "ftp://example.com/spec.md",
    "file://other-computer/spec.md",
    "https://",
    "spec%00.md",
    "spec%FF.md",
  ])("rejects unsafe or malformed link %s", (href) => {
    expect(resolveDocumentLink(href, documentPath)).toBeNull();
  });
});

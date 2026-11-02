import { describe, expect, it } from "vitest";
import { fileUrlForPath } from "./fileUrl";
import { resolveImageSource } from "./imageSource";

const documentPath = "/notes/project/readme.md";

describe("resolveImageSource", () => {
  it("resolves relative images from the document's directory", () => {
    expect(resolveImageSource("images/photo.png", documentPath)).toEqual({
      kind: "local",
      path: "/notes/project/images/photo.png",
      suffix: "",
    });
    expect(resolveImageSource("../assets/photo.png", documentPath)).toEqual({
      kind: "local",
      path: "/notes/assets/photo.png",
      suffix: "",
    });
  });

  it("decodes spaces and special characters in image filenames", () => {
    expect(
      resolveImageSource("images/screen%20shot%23one%25.png", documentPath)
    ).toEqual({
      kind: "local",
      path: "/notes/project/images/screen shot#one%.png",
      suffix: "",
    });
    expect(resolveImageSource("screen shot.png", documentPath)?.kind).toBe(
      "local"
    );
  });

  it("preserves literal percent signs that aren't valid URL escapes", () => {
    expect(resolveImageSource("100%.png", documentPath)).toEqual({
      kind: "local",
      path: "/notes/project/100%.png",
      suffix: "",
    });
  });

  it("encodes special characters in the document's own path", () => {
    expect(
      resolveImageSource("photo.png", "/notes/project #1/100% complete.md")
    ).toEqual({
      kind: "local",
      path: "/notes/project #1/photo.png",
      suffix: "",
    });
  });

  it.each([
    "/images/photo.png",
    "file:///images/photo.png",
    "file://localhost/images/photo.png",
  ])("supports the absolute local source %s", (source) => {
    expect(resolveImageSource(source, documentPath)).toEqual({
      kind: "local",
      path: "/images/photo.png",
      suffix: "",
    });
  });

  it("keeps URL query strings and SVG fragments out of the filesystem path", () => {
    expect(
      resolveImageSource("diagram.svg?v=1#overview", documentPath)
    ).toEqual({
      kind: "local",
      path: "/notes/project/diagram.svg",
      suffix: "?v=1#overview",
    });
  });

  it.each(["https://example.com/photo.png", "http://example.com/photo.png"])(
    "preserves the remote source %s",
    (url) => {
      expect(resolveImageSource(url, documentPath)).toEqual({
        kind: "url",
        url,
      });
    }
  );

  it("uses HTTPS for protocol-relative remote images", () => {
    expect(resolveImageSource("//example.com/photo.png", documentPath)).toEqual(
      {
        kind: "url",
        url: "https://example.com/photo.png",
      }
    );
  });

  it("accepts image data URLs", () => {
    const url = "data:image/png;base64,aGVsbG8=";
    expect(resolveImageSource(url, documentPath)).toEqual({ kind: "url", url });
    const svg = "data:image/svg+xml,%3Csvg%3E%3C/svg%3E";
    expect(resolveImageSource(svg, documentPath)).toEqual({
      kind: "url",
      url: svg,
    });
  });

  it.each([
    undefined,
    "",
    "  ",
    "javascript:alert(1)",
    "vbscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "data:image/png;base64",
    "ftp://example.com/photo.png",
    "file://other-computer/photo.png",
    "image%00.png",
    "image%FF.png",
  ])("rejects unsupported or malformed source %s", (source) => {
    expect(resolveImageSource(source, documentPath)).toBeNull();
  });
});

describe("fileUrlForPath", () => {
  it("round-trips paths containing spaces, fragments, and percent signs", () => {
    const path = "/notes/my #1 100%.png";
    expect(resolveImageSource(fileUrlForPath(path), documentPath)).toEqual({
      kind: "local",
      path,
      suffix: "",
    });
  });
});

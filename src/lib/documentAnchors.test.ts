import { describe, expect, it, vi } from "vitest";
import { scrollToDocumentHash } from "./documentAnchors";

function content(html: string) {
  const container = document.createElement("div");
  container.innerHTML = html;
  for (const el of container.querySelectorAll<HTMLElement>("*")) {
    el.scrollIntoView = vi.fn();
  }
  return container;
}

describe("scrollToDocumentHash", () => {
  it("matches GitHub heading slugs, including inline formatting and punctuation", () => {
    const container = content(
      "<h2>Design <em>details</em>: <code>v2</code>!</h2>"
    );
    expect(scrollToDocumentHash(container, "#design-details-v2")).toBe(true);
    expect(container.querySelector("h2")!.scrollIntoView).toHaveBeenCalledWith({
      block: "start",
      inline: "nearest",
    });
  });

  it("numbers duplicate headings in document order", () => {
    const container = content(
      "<h2>Details</h2><h3>Details</h3><h4>Details</h4>"
    );
    expect(scrollToDocumentHash(container, "#details-1")).toBe(true);
    expect(
      container.querySelector("h2")!.scrollIntoView
    ).not.toHaveBeenCalled();
    expect(
      container.querySelector("h3")!.scrollIntoView
    ).toHaveBeenCalledOnce();
    expect(
      container.querySelector("h4")!.scrollIntoView
    ).not.toHaveBeenCalled();
  });

  it("decodes Unicode fragments", () => {
    const container = content("<h2>\u8bbe\u8ba1</h2>");
    expect(scrollToDocumentHash(container, "#%E8%AE%BE%E8%AE%A1")).toBe(true);
    expect(
      container.querySelector("h2")!.scrollIntoView
    ).toHaveBeenCalledOnce();
  });

  it.each(["id", "name"])(
    "matches sanitized explicit HTML %s anchors",
    (attribute) => {
      const container = content(
        `<a ${attribute}="user-content-custom"></a><h2>Custom</h2>`
      );
      expect(scrollToDocumentHash(container, "#custom")).toBe(true);
      expect(
        container.querySelector("a")!.scrollIntoView
      ).toHaveBeenCalledOnce();
      expect(
        container.querySelector("h2")!.scrollIntoView
      ).not.toHaveBeenCalled();
    }
  );

  it("matches a literal id without interpolating it into a CSS selector", () => {
    const container = content('<div id="user-content-detail[1]"></div>');
    expect(scrollToDocumentHash(container, "#detail%5B1%5D")).toBe(true);
    expect(container.firstElementChild!.scrollIntoView).toHaveBeenCalledOnce();
  });

  it("includes image alt text in heading slugs", () => {
    const container = content('<h2><img alt="Logo"> details</h2>');
    expect(scrollToDocumentHash(container, "#logo-details")).toBe(true);
  });

  it.each(["#", "", "#top"])("scrolls %s to the top of this tab", (hash) => {
    const container = content("<p>Text</p>");
    container.scrollTop = 120;
    expect(scrollToDocumentHash(container, hash)).toBe(true);
    expect(container.scrollTop).toBe(0);
  });

  it.each(["#missing", "#%FF"])("leaves scroll alone for %s", (hash) => {
    const container = content("<h2>Details</h2>");
    container.scrollTop = 120;
    expect(scrollToDocumentHash(container, hash)).toBe(false);
    expect(container.scrollTop).toBe(120);
    expect(
      container.querySelector("h2")!.scrollIntoView
    ).not.toHaveBeenCalled();
  });
});

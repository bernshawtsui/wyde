import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TabContent, type Tab } from "./TabContent";
import { tableKeyForHeaders } from "./lib/tableKey";

vi.mock("./hooks/useFileWatcher", () => ({ useFileWatcher: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: vi.fn(
    (path: string) => `asset://localhost/${encodeURIComponent(path)}`
  ),
}));

const path = "/notes/project/readme.md";

function renderTab(
  source: string,
  overrides: Partial<Tab> = {},
  isActive = true
) {
  const props = {
    tab: {
      path,
      kind: "markdown" as const,
      source,
      tables: {},
      ...overrides,
    },
    isActive,
    onSourceCommit: vi.fn(),
    onTableChange: vi.fn(),
    onPositionChange: vi.fn(),
    onEditStart: vi.fn(),
    onEditEnd: vi.fn(),
    onWatcherChange: vi.fn(),
    onOpenFile: vi.fn(),
    onOpenUrl: vi.fn(),
  };
  const result = render(<TabContent {...props} />);
  return {
    ...result,
    props,
    onSourceCommit: props.onSourceCommit,
    onOpenFile: props.onOpenFile,
    onOpenUrl: props.onOpenUrl,
  };
}

afterEach(() => vi.restoreAllMocks());

describe("TabContent links", () => {
  it.each([
    [
      "design/multi-recharge-conversion.md",
      "/notes/project/design/multi-recharge-conversion.md",
    ],
    ["../spec.md", "/notes/spec.md"],
    ["file:///notes/spec.md", "/notes/spec.md"],
  ])("opens %s in Wyde without browser navigation", (href, resolvedPath) => {
    const { onOpenFile, onOpenUrl, onSourceCommit } = renderTab(
      `[Design](${href})`
    );
    const link = screen.getByRole("link", { name: "Design" });
    expect(link).toHaveAttribute("href", `file://${resolvedPath}`);
    expect(fireEvent.click(link)).toBe(false);
    expect(onOpenFile).toHaveBeenCalledWith(resolvedPath, undefined);
    expect(onOpenUrl).not.toHaveBeenCalled();
    expect(onSourceCommit).not.toHaveBeenCalled();
  });

  it("keeps encoded filenames and fragments intact in the rendered href", () => {
    const { onOpenFile } = renderTab("[Design](my%20%231%20100%25.md#details)");
    const link = screen.getByRole("link", { name: "Design" });
    expect(link).toHaveAttribute(
      "href",
      "file:///notes/project/my%20%231%20100%25.md#details"
    );
    fireEvent.click(link);
    expect(onOpenFile).toHaveBeenCalledWith(
      "/notes/project/my #1 100%.md",
      "#details"
    );
  });

  it("routes reference-style and HTML links through the same file loader", () => {
    const { onOpenFile } = renderTab(
      '[Design][spec]\n\n[spec]: design/spec.md\n\n<a href="other.md">Other</a>'
    );
    fireEvent.click(screen.getByRole("link", { name: "Design" }));
    fireEvent.click(screen.getByRole("link", { name: "Other" }));
    expect(onOpenFile).toHaveBeenCalledWith(
      "/notes/project/design/spec.md",
      undefined
    );
    expect(onOpenFile).toHaveBeenCalledWith(
      "/notes/project/other.md",
      undefined
    );
  });

  it("opens local files on Cmd-click too, including file URLs in properties", () => {
    const { onOpenFile, onOpenUrl } = renderTab(
      '---\nspec: "file:///notes/spec.md#details"\n---\n\n[Design](design/spec.md)'
    );
    fireEvent.click(screen.getByRole("link", { name: "Design" }), {
      metaKey: true,
    });
    fireEvent.click(
      screen.getByRole("link", { name: "file:///notes/spec.md#details" }),
      { metaKey: true }
    );
    expect(onOpenFile).toHaveBeenCalledWith(
      "/notes/project/design/spec.md",
      undefined
    );
    expect(onOpenFile).toHaveBeenCalledWith("/notes/spec.md", "#details");
    expect(onOpenUrl).not.toHaveBeenCalled();
  });

  it("preserves external links' modifier-click behavior", () => {
    const { onOpenUrl, onOpenFile } = renderTab(
      "[Website](https://example.com/docs)"
    );
    const link = screen.getByRole("link", { name: "Website" });
    expect(fireEvent.click(link)).toBe(false);
    expect(onOpenUrl).not.toHaveBeenCalled();
    fireEvent.click(link, { metaKey: true });
    fireEvent.click(link, { ctrlKey: true });
    expect(onOpenUrl).toHaveBeenCalledTimes(2);
    expect(onOpenUrl).toHaveBeenCalledWith("https://example.com/docs");
    expect(onOpenFile).not.toHaveBeenCalled();
  });

  it("prevents links from starting a block or cell edit", () => {
    renderTab(
      "[Design](spec.md)\n\n| Link |\n| --- |\n| [Cell link](spec.md) |\n"
    );
    fireEvent.doubleClick(screen.getByRole("link", { name: "Design" }));
    fireEvent.click(screen.getByRole("link", { name: "Cell link" }));
    fireEvent.doubleClick(screen.getByRole("link", { name: "Cell link" }));
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("blocks unsafe links and middle-click webview navigation", () => {
    const { onOpenFile, onOpenUrl } = renderTab(
      '[Unsafe](javascript:alert%281%29)\n\n<a href="data:text/html,hello">HTML</a>\n\n[Design](spec.md)'
    );
    for (const name of ["Unsafe", "HTML"]) {
      const link = screen.getByText(name).closest("a")!;
      expect(link).not.toHaveAttribute("href");
      expect(fireEvent.click(link, { metaKey: true })).toBe(false);
    }
    expect(
      fireEvent(
        screen.getByRole("link", { name: "Design" }),
        new MouseEvent("auxclick", {
          bubbles: true,
          cancelable: true,
          button: 1,
        })
      )
    ).toBe(false);
    expect(onOpenFile).not.toHaveBeenCalled();
    expect(onOpenUrl).not.toHaveBeenCalled();
  });

  it("routes in-page anchors to the current document", () => {
    const { onOpenFile } = renderTab("[Details](#details)\n\n## Details");
    fireEvent.click(screen.getByRole("link", { name: "Details" }));
    expect(onOpenFile).toHaveBeenCalledWith(path, "#details");
  });

  it("scrolls an active target tab once per navigation request", () => {
    const scroll = vi
      .spyOn(HTMLElement.prototype, "scrollIntoView")
      .mockImplementation(() => {});
    const { props, rerender } = renderTab("## Details", {
      navigation: { hash: "#details", id: 1 },
    });
    expect(scroll).toHaveBeenCalledOnce();
    expect(scroll.mock.contexts[0]).toBe(
      screen.getByRole("heading", { name: "Details" })
    );
    rerender(<TabContent {...props} isActive={false} />);
    rerender(<TabContent {...props} />);
    expect(scroll).toHaveBeenCalledOnce();
    rerender(
      <TabContent
        {...props}
        tab={{ ...props.tab, navigation: { hash: "#details", id: 2 } }}
      />
    );
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it("waits for an inactive tab to become active before scrolling", () => {
    const scroll = vi
      .spyOn(HTMLElement.prototype, "scrollIntoView")
      .mockImplementation(() => {});
    const { props, rerender } = renderTab(
      "## Details",
      { navigation: { hash: "#details", id: 1 } },
      false
    );
    expect(scroll).not.toHaveBeenCalled();
    rerender(<TabContent {...props} isActive />);
    expect(scroll).toHaveBeenCalledOnce();
  });

  it("preserves sanitized ids on raw HTML headings and paragraphs", () => {
    const scroll = vi
      .spyOn(HTMLElement.prototype, "scrollIntoView")
      .mockImplementation(() => {});
    renderTab('<h2 id="custom">Details</h2>\n\n<p id="paragraph">Text</p>', {
      navigation: { hash: "#custom", id: 1 },
    });
    const heading = screen.getByRole("heading", { name: "Details" });
    expect(heading).toHaveAttribute("id", "user-content-custom");
    expect(screen.getByText("Text")).toHaveAttribute(
      "id",
      "user-content-paragraph"
    );
    expect(scroll.mock.contexts[0]).toBe(heading);
  });
});

describe("TabContent images", () => {
  it("renders document-relative Markdown images", () => {
    renderTab("![Photo](../assets/screen%20shot.png)");
    expect(screen.getByRole("img", { name: "Photo" })).toHaveAttribute(
      "src",
      "asset://localhost/%2Fnotes%2Fassets%2Fscreen%20shot.png?wyde_revision=0"
    );
  });

  it("renders HTML images used by GitHub-style READMEs", () => {
    renderTab(
      '<p align="center"><img src="assets/logo.png" alt="Logo" width="220" height="100"></p>'
    );
    const image = screen.getByRole("img", { name: "Logo" });
    expect(image).toHaveAttribute(
      "src",
      "asset://localhost/%2Fnotes%2Fproject%2Fassets%2Flogo.png?wyde_revision=0"
    );
    expect(image).toHaveAttribute("width", "220");
    expect(image).toHaveAttribute("height", "100");
  });

  it("renders reference-style Markdown images", () => {
    renderTab("![Photo][photo]\n\n[photo]: images/photo.png");
    expect(screen.getByRole("img", { name: "Photo" })).toHaveAttribute(
      "src",
      "asset://localhost/%2Fnotes%2Fproject%2Fimages%2Fphoto.png?wyde_revision=0"
    );
  });

  it("allows HTTP(S), local file URLs, and image data URLs", () => {
    renderTab(
      "![Remote](https://example.com/photo.png)\n\n![Local](file:///notes/photo.png)\n\n![Inline](data:image/png;base64,aGVsbG8=)"
    );
    expect(screen.getByRole("img", { name: "Remote" })).toHaveAttribute(
      "src",
      "https://example.com/photo.png"
    );
    expect(screen.getByRole("img", { name: "Local" })).toHaveAttribute(
      "src",
      "asset://localhost/%2Fnotes%2Fphoto.png?wyde_revision=0"
    );
    expect(screen.getByRole("img", { name: "Inline" })).toHaveAttribute(
      "src",
      "data:image/png;base64,aGVsbG8="
    );
  });

  it("sanitizes raw HTML rather than allowing scripts or event handlers", () => {
    const { container } = renderTab(
      '<img src="photo.png" alt="Photo" onerror="alert(1)"><script>alert(1)</script><iframe src="https://example.com"></iframe>'
    );
    expect(screen.getByRole("img", { name: "Photo" })).not.toHaveAttribute(
      "onerror"
    );
    expect(container.querySelector("script, iframe")).toBeNull();
  });

  it("does not enable executable URLs in HTML images or links", () => {
    const { container } = renderTab(
      '<img src="javascript:alert(1)" alt="Unsafe"><a href="javascript:alert(1)">Unsafe link</a>'
    );
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("Unsafe link").closest("a")).not.toHaveAttribute(
      "href"
    );
  });

  it("previews standalone image tabs without the binary placeholder", () => {
    const { onSourceCommit } = renderTab("", {
      kind: "image",
      path: "/notes/photo.png",
    });
    expect(screen.getByRole("img", { name: "photo.png" })).toHaveAttribute(
      "src",
      "asset://localhost/%2Fnotes%2Fphoto.png?wyde_revision=0"
    );
    expect(
      screen.queryByText(/can't display|can’t display/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(onSourceCommit).not.toHaveBeenCalled();
  });

  it("preserves source offsets for table edits after an HTML image", () => {
    const source =
      '<img src="photo.png" alt="Photo">\n\n| Name | Value |\n| --- | --- |\n| one | two |\n';
    const { onSourceCommit } = renderTab(source);
    fireEvent.doubleClick(screen.getByRole("cell", { name: "two" }));
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "new" } });
    fireEvent.blur(input);
    expect(onSourceCommit).toHaveBeenCalledWith(
      path,
      source,
      source.replace(" two |", " new |")
    );
  });

  it("preserves source offsets for paragraph edits after an image", () => {
    const source = "![Photo](photo.png)\n\nOriginal paragraph.\n";
    const { onSourceCommit } = renderTab(source);
    fireEvent.doubleClick(screen.getByText("Original paragraph."));
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "Updated paragraph." } });
    fireEvent.blur(input);
    expect(onSourceCommit).toHaveBeenCalledWith(
      path,
      source,
      source.replace("Original paragraph.", "Updated paragraph.")
    );
  });

  it("keeps raw HTML paragraphs and cells read-only", () => {
    renderTab(
      "<p>HTML paragraph</p>\n\n<table><tbody><tr><td>HTML cell</td></tr></tbody></table>"
    );
    fireEvent.doubleClick(screen.getByText("HTML paragraph"));
    fireEvent.doubleClick(screen.getByRole("cell", { name: "HTML cell" }));
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });
});

describe("TabContent rendering stability", () => {
  const source =
    "Intro paragraph.\n\n| Name | Value |\n| --- | --- |\n| one | two |\n";

  it("keeps the same DOM nodes when re-rendered with unrelated prop changes", () => {
    const { props, rerender } = renderTab(source);
    const cell = screen.getByRole("cell", { name: "two" });
    const paragraph = screen.getByText("Intro paragraph.");
    rerender(<TabContent {...props} isActive={false} />);
    rerender(<TabContent {...props} onOpenUrl={vi.fn()} />);
    rerender(<TabContent {...props} tab={{ ...props.tab, revision: 4 }} />);
    expect(screen.getByRole("cell", { name: "two" })).toBe(cell);
    expect(screen.getByText("Intro paragraph.")).toBe(paragraph);
  });

  it("does not discard an in-progress cell edit when the tab re-renders", () => {
    const { props, rerender, onSourceCommit } = renderTab(source);
    fireEvent.doubleClick(screen.getByRole("cell", { name: "two" }));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "half-typed" },
    });
    rerender(<TabContent {...props} onOpenUrl={vi.fn()} />);
    rerender(<TabContent {...props} tab={{ ...props.tab, revision: 1 }} />);
    const input = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(input.value).toBe("half-typed");
    fireEvent.blur(input);
    expect(onSourceCommit).toHaveBeenCalledWith(
      path,
      source,
      source.replace(" two |", " half-typed |")
    );
  });

  it("applies new column widths without re-creating the table's cells", () => {
    const { props, rerender, container } = renderTab(source);
    const cell = screen.getByRole("cell", { name: "two" });
    const key = tableKeyForHeaders(["Name", "Value"]);
    rerender(
      <TabContent
        {...props}
        tab={{ ...props.tab, tables: { [key]: { widths: [120, 340] } } }}
      />
    );
    const cols = container.querySelectorAll<HTMLElement>("colgroup col");
    expect(cols[0].style.width).toBe("120px");
    expect(cols[1].style.width).toBe("340px");
    expect(screen.getByRole("cell", { name: "two" })).toBe(cell);
  });
});

describe("TabContent fenced code", () => {
  const tokens = (container: HTMLElement, type: string) =>
    Array.from(
      container.querySelectorAll(`pre .tok-${type}`),
      (e) => e.textContent
    );

  it("colors python, sql and yaml blocks, by any common fence name", () => {
    const { container } = renderTab(
      [
        "```py",
        "def load(path):  # read",
        "    return None",
        "```",
        "",
        "```SQL",
        "SELECT id FROM users WHERE name = 'x'",
        "```",
        "",
        "```yml",
        "port: 8080",
        "```",
      ].join("\n")
    );
    expect(tokens(container, "keyword")).toEqual([
      "def",
      "return",
      "SELECT",
      "FROM",
      "WHERE",
    ]);
    expect(tokens(container, "definition")).toEqual(["load"]);
    expect(tokens(container, "comment")).toEqual(["# read"]);
    expect(tokens(container, "string")).toEqual(["'x'"]);
    expect(tokens(container, "key")).toEqual(["port"]);
    expect(tokens(container, "number")).toEqual(["8080"]);
  });

  it("keeps the code's text exactly as written", () => {
    const code = "x = {'a': 1}\n\n\nprint(x)  # done";
    const { container } = renderTab("```python\n" + code + "\n```");
    expect(container.querySelector("pre code")!.textContent).toBe(code + "\n");
  });

  it("colors other languages once their grammar has loaded", async () => {
    const code = "const n = 1_000; // count";
    const { container } = renderTab("```js\n" + code + "\n```");
    // Readable at once…
    expect(container.querySelector("pre code")!.textContent).toBe(code + "\n");
    // …and colored a moment later, with the same text.
    await waitFor(() =>
      expect(tokens(container, "keyword")).toEqual(["const"])
    );
    expect(tokens(container, "number")).toEqual(["1_000"]);
    expect(tokens(container, "comment")).toEqual(["// count"]);
    expect(container.querySelector("pre code")!.textContent).toBe(code + "\n");
  });

  it("leaves unknown languages, unlabelled blocks and inline code plain", async () => {
    const { container } = renderTab(
      "Inline `def x` here.\n\n```klingon\nreturn 1\n```\n\n```\nselect 1\n```"
    );
    await new Promise((done) => setTimeout(done, 20));
    expect(container.querySelectorAll(".tok")).toHaveLength(0);
    expect(container.querySelectorAll("pre code")).toHaveLength(2);
  });
});

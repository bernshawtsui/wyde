import { describe, expect, it } from "vitest";
import { findRangesInContainer } from "./useDocumentSearch";

function makeContainer(html: string): HTMLElement {
  const div = document.createElement("div");
  div.innerHTML = html;
  document.body.appendChild(div);
  return div;
}

describe("findRangesInContainer", () => {
  it("returns no ranges for an empty query", () => {
    const c = makeContainer("<p>hello world</p>");
    expect(findRangesInContainer(c, "")).toEqual([]);
  });

  it("finds multiple case-insensitive matches in one text node", () => {
    const c = makeContainer("<p>Foo foo fOO</p>");
    const ranges = findRangesInContainer(c, "foo");
    expect(ranges).toHaveLength(3);
    for (const r of ranges) expect(r.toString().toLowerCase()).toBe("foo");
  });

  it("finds a match that inline formatting splits across text nodes", () => {
    const c = makeContainer("<p>alpha</p><p><strong>al</strong>pha beta</p>");
    const ranges = findRangesInContainer(c, "alpha");
    expect(ranges).toHaveLength(2);
    expect(ranges.map((r) => r.toString())).toEqual(["alpha", "alpha"]);
    // The second match starts in the <strong> and ends in the bare text.
    expect(ranges[1].startContainer.parentElement?.tagName).toBe("STRONG");
    expect(ranges[1].endContainer.parentElement?.tagName).toBe("P");
    expect(ranges[1].endOffset).toBe(3);
  });

  it("finds phrases across syntax-colored tokens in a code block", () => {
    const c = makeContainer(
      '<pre><code><span class="tok">def</span> <span class="tok">load</span>(path):\n    <span class="tok">return</span> 1</code></pre>'
    );
    const ranges = findRangesInContainer(c, "def load(");
    expect(ranges).toHaveLength(1);
    expect(ranges[0].toString()).toBe("def load(");
    expect(findRangesInContainer(c, "RETURN 1")).toHaveLength(1);
  });

  it("does not join the end of one block to the start of the next", () => {
    const c = makeContainer(
      "<p>foo</p><p>bar</p><table><tbody><tr><td>ab</td><td>cd</td></tr></tbody></table><ul><li>one</li><li>two</li></ul>"
    );
    expect(findRangesInContainer(c, "foobar")).toHaveLength(0);
    expect(findRangesInContainer(c, "abcd")).toHaveLength(0);
    expect(findRangesInContainer(c, "onetwo")).toHaveLength(0);
  });

  it("keeps a list item's text apart from its nested list", () => {
    const c = makeContainer(
      "<ul><li>outer<ul><li>inner</li></ul>tail</li></ul>"
    );
    expect(findRangesInContainer(c, "outerinner")).toHaveLength(0);
    expect(findRangesInContainer(c, "innertail")).toHaveLength(0);
    expect(findRangesInContainer(c, "inner")).toHaveLength(1);
  });

  it("matches a space in the query against a line break in the text", () => {
    const c = makeContainer("<p>first line\nsecond <em>line</em></p>");
    const ranges = findRangesInContainer(c, "line second line");
    expect(ranges).toHaveLength(1);
    expect(ranges[0].toString()).toBe("line\nsecond line");
  });

  it("ends a match exactly at a node boundary without spilling over", () => {
    const c = makeContainer("<p><b>ab</b><i>cd</i></p>");
    const [range] = findRangesInContainer(c, "ab");
    expect(range.endContainer.parentElement?.tagName).toBe("B");
    expect(range.endOffset).toBe(2);
    const [second] = findRangesInContainer(c, "cd");
    expect(second.startContainer.parentElement?.tagName).toBe("I");
    expect(second.startOffset).toBe(0);
  });

  it("skips text inside .mermaid-block", () => {
    const c = makeContainer(
      "<p>visible foo</p><div class='mermaid-block'><span>hidden foo</span></div>"
    );
    const ranges = findRangesInContainer(c, "foo");
    expect(ranges).toHaveLength(1);
  });

  it("skips text inside .search-bar so the input doesn't self-match", () => {
    const c = makeContainer(
      "<div class='search-bar'><span>foo</span></div><p>foo</p>"
    );
    const ranges = findRangesInContainer(c, "foo");
    expect(ranges).toHaveLength(1);
  });

  it("returns ranges with correct offsets", () => {
    const c = makeContainer("<p>abcXYZdef</p>");
    const ranges = findRangesInContainer(c, "xyz");
    expect(ranges).toHaveLength(1);
    expect(ranges[0].startOffset).toBe(3);
    expect(ranges[0].endOffset).toBe(6);
    expect(ranges[0].toString()).toBe("XYZ");
  });

  it("handles overlapping-input correctly (advances past each match)", () => {
    // Searching "aa" in "aaaa" should yield 2 non-overlapping matches.
    const c = makeContainer("<p>aaaa</p>");
    const ranges = findRangesInContainer(c, "aa");
    expect(ranges).toHaveLength(2);
  });

  it("returns empty when nothing matches", () => {
    const c = makeContainer("<p>hello</p>");
    expect(findRangesInContainer(c, "zzz")).toEqual([]);
  });
});

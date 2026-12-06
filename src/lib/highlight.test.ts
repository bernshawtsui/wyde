import { describe, expect, it } from "vitest";
import {
  MAX_LAZY_HIGHLIGHT_CHARS,
  isLanguageReady,
  languageForFence,
  languageForPath,
  loadLanguage,
  tokenizeCode,
  tokensFromHljsHtml,
} from "./highlight";

const typesOf = (tokens: { type: string; value: string }[], type: string) =>
  tokens.filter((t) => t.type === type).map((t) => t.value);

describe("languageForFence", () => {
  it("accepts language names, in any case", () => {
    expect(languageForFence("sql")).toBe("sql");
    expect(languageForFence("Python")).toBe("python");
    expect(languageForFence("JSON")).toBe("json");
    expect(languageForFence("rust")).toBe("rust");
  });

  it("accepts the short names people write", () => {
    expect(languageForFence("py")).toBe("python");
    expect(languageForFence("yml")).toBe("yaml");
    expect(languageForFence("sh")).toBe("bash");
    expect(languageForFence("zsh")).toBe("bash");
    expect(languageForFence("ts")).toBe("typescript");
    expect(languageForFence("tsx")).toBe("typescript");
    expect(languageForFence("js")).toBe("javascript");
    expect(languageForFence("html")).toBe("xml");
    expect(languageForFence("c++")).toBe("cpp");
    expect(languageForFence("c#")).toBe("csharp");
    expect(languageForFence("toml")).toBe("ini");
    expect(languageForFence("golang")).toBe("go");
  });

  it("leaves unknown or missing languages plain", () => {
    expect(languageForFence(undefined)).toBeNull();
    expect(languageForFence("")).toBeNull();
    expect(languageForFence("klingon")).toBeNull();
    expect(languageForFence("mermaid")).toBeNull();
    // Object keys that aren't languages.
    expect(languageForFence("constructor")).toBeNull();
    expect(languageForFence("toString")).toBeNull();
  });
});

describe("languageForPath", () => {
  it("goes by extension, ignoring case and directories", () => {
    expect(languageForPath("/a/b/main.rs")).toBe("rust");
    expect(languageForPath("/a/App.TSX")).toBe("typescript");
    expect(languageForPath("/a/b.c/run.sh")).toBe("bash");
    expect(languageForPath("/a/settings.toml")).toBe("ini");
    expect(languageForPath("/a/index.html")).toBe("xml");
    expect(languageForPath("/a/data.json")).toBe("json");
    expect(languageForPath("/a/stubs.pyi")).toBe("python");
    expect(languageForPath("/a/query.sql")).toBe("sql");
    expect(languageForPath("archive.tar.go")).toBe("go");
  });

  it("knows a few files by name", () => {
    expect(languageForPath("/srv/Dockerfile")).toBe("dockerfile");
    expect(languageForPath("/srv/Makefile")).toBe("makefile");
  });

  it("leaves other files plain", () => {
    expect(languageForPath("/a/notes.txt")).toBeNull();
    expect(languageForPath("/a/LICENSE")).toBeNull();
    expect(languageForPath("/a/.gitignore")).toBeNull();
    expect(languageForPath("/a/archive.zip")).toBeNull();
    expect(languageForPath("/a.rs/README")).toBeNull();
    // Extensions that happen to be names every object has.
    expect(languageForPath("/a/odd.constructor")).toBeNull();
    expect(languageForPath("/a/odd.toString")).toBeNull();
    expect(languageForPath("/a/__proto__")).toBeNull();
  });
});

describe("tokensFromHljsHtml", () => {
  it("maps scopes to token types and keeps unscoped text plain", () => {
    expect(
      tokensFromHljsHtml(
        '<span class="hljs-keyword">const</span> x = <span class="hljs-number">1</span>;'
      )
    ).toEqual([
      { type: "keyword", value: "const" },
      { type: "plain", value: " x = " },
      { type: "number", value: "1" },
      { type: "plain", value: ";" },
    ]);
  });

  it("decodes the entities highlight.js escapes", () => {
    const tokens = tokensFromHljsHtml(
      '<span class="hljs-string">&quot;a &lt; b &amp;&amp; c &gt; d&#x27;&quot;</span>'
    );
    expect(tokens).toEqual([{ type: "string", value: '"a < b && c > d\'"' }]);
  });

  it("does not decode twice", () => {
    expect(tokensFromHljsHtml("&amp;lt;")).toEqual([
      { type: "plain", value: "&lt;" },
    ]);
  });

  it("lets a nested scope override, then returns to the outer one", () => {
    const tokens = tokensFromHljsHtml(
      '<span class="hljs-string">`a ${<span class="hljs-subst">x</span>} b`</span>'
    );
    expect(tokens.map((t) => t.value).join("")).toBe("`a ${x} b`");
    expect(tokens[0]).toEqual({ type: "string", value: "`a ${" });
    expect(tokens[tokens.length - 1]).toEqual({
      type: "string",
      value: "} b`",
    });
    expect(tokens[1].value).toBe("x");
    expect(tokens[1].type).not.toBe("string");
  });

  it("gives an unknown scope the color of what encloses it", () => {
    expect(
      tokensFromHljsHtml(
        '<span class="hljs-comment">a <span class="hljs-nonsense">b</span> c</span>'
      )
    ).toEqual([{ type: "comment", value: "a b c" }]);
  });

  it("reads multi-part class names by their first part", () => {
    const [token] = tokensFromHljsHtml(
      '<span class="hljs-title function_">load</span>'
    );
    expect(token).toEqual({ type: "definition", value: "load" });
  });

  it("handles empty input", () => {
    expect(tokensFromHljsHtml("")).toEqual([]);
  });
});

describe("tokenizeCode", () => {
  it("colors the built-in languages straight away", () => {
    expect(isLanguageReady("sql")).toBe(true);
    expect(isLanguageReady("yaml")).toBe(true);
    expect(isLanguageReady("python")).toBe(true);
    const tokens = tokenizeCode("python", "def f():\n    return 1\n")!;
    expect(typesOf(tokens, "keyword")).toEqual(["def", "return"]);
    expect(typesOf(tokens, "definition")).toEqual(["f"]);
  });

  it("returns null for a language that has not been loaded", () => {
    expect(isLanguageReady("lua")).toBe(false);
    expect(tokenizeCode("lua", "local x = 1")).toBeNull();
    expect(tokenizeCode("klingon", "x")).toBeNull();
  });

  it("loads a language on demand and then colors it", async () => {
    const source =
      'export async function load(path: string): Promise<void> {\n  const n = 1_000; // count\n  return read(`${path}.md`, "x" < "y" && n > 2);\n}\n';
    expect(await loadLanguage("typescript")).toBe(true);
    expect(isLanguageReady("typescript")).toBe(true);
    const tokens = tokenizeCode("typescript", source)!;
    // The text shown is exactly the text in the file.
    expect(tokens.map((t) => t.value).join("")).toBe(source);
    expect(typesOf(tokens, "keyword")).toEqual(
      expect.arrayContaining(["export", "async", "function", "const", "return"])
    );
    expect(typesOf(tokens, "comment")).toEqual(["// count"]);
    expect(typesOf(tokens, "number")).toEqual(
      expect.arrayContaining(["1_000", "2"])
    );
    expect(typesOf(tokens, "string")).toEqual(
      expect.arrayContaining(['"x"', '"y"'])
    );
    expect(typesOf(tokens, "definition")).toContain("load");
  });

  it("colors JSON keys, values and literals", async () => {
    expect(await loadLanguage("json")).toBe(true);
    const source = '{ "name": "wyde", "port": 8080, "ok": true, "x": null }';
    const tokens = tokenizeCode("json", source)!;
    expect(tokens.map((t) => t.value).join("")).toBe(source);
    expect(typesOf(tokens, "key")).toEqual(['"name"', '"port"', '"ok"', '"x"']);
    expect(typesOf(tokens, "string")).toEqual(['"wyde"']);
    expect(typesOf(tokens, "number")).toEqual(["8080"]);
    expect(typesOf(tokens, "boolean")).toEqual(["true", "null"]);
  });

  it("marks added and removed lines in a diff", async () => {
    expect(await loadLanguage("diff")).toBe(true);
    const tokens = tokenizeCode(
      "diff",
      "--- a\n+++ b\n-old line\n+new line\n"
    )!;
    expect(typesOf(tokens, "addition")).toEqual(["+new line"]);
    expect(typesOf(tokens, "deletion")).toEqual(["-old line"]);
  });

  it("shares one load between callers and can be asked again", async () => {
    const [a, b] = await Promise.all([loadLanguage("go"), loadLanguage("go")]);
    expect([a, b]).toEqual([true, true]);
    expect(await loadLanguage("go")).toBe(true);
    expect(tokenizeCode("go", "package main")).not.toBeNull();
  });

  it("refuses a language it does not know", async () => {
    expect(await loadLanguage("klingon")).toBe(false);
    expect(await loadLanguage("constructor")).toBe(false);
    expect(isLanguageReady("klingon")).toBe(false);
    expect(isLanguageReady("constructor")).toBe(false);
    expect(tokenizeCode("constructor", "x")).toBeNull();
  });

  it("shows very large files plain rather than stalling", async () => {
    expect(await loadLanguage("json")).toBe(true);
    const big = `"${"x".repeat(MAX_LAZY_HIGHLIGHT_CHARS)}"`;
    expect(tokenizeCode("json", big)).toBeNull();
    // The built-in tokenizers have no such limit.
    expect(tokenizeCode("sql", "SELECT 1")).not.toBeNull();
  });
});

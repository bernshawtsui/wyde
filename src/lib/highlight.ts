import type { HLJSApi, LanguageFn } from "highlight.js";
import { tokenizePython } from "./pythonHighlight";
import { tokenizeSql } from "./sqlHighlight";
import { tokenizeYaml } from "./yamlHighlight";

/**
 * Syntax coloring for code files and fenced markdown code blocks.
 *
 * SQL, YAML and Python — what wyde is mostly pointed at — have small
 * tokenizers of their own that are always loaded. Every other language comes
 * from highlight.js, fetched the first time a file or block needs it, so
 * none of it is paid for until then.
 */

/** A canonical language id, e.g. `"python"` or `"typescript"`. */
export type CodeLanguage = string;

/**
 * A run of source text and how to color it. `type` becomes a `tok-<type>`
 * class; `plain` runs are rendered as bare text. Tokens always concatenate
 * back to the exact input.
 */
export interface CodeToken {
  type: string;
  value: string;
}

const BUILT_IN: Record<string, (source: string) => CodeToken[]> = {
  sql: tokenizeSql,
  yaml: tokenizeYaml,
  python: tokenizePython,
};

type Loader = () => Promise<{ default: LanguageFn }>;

/** Each import is its own chunk in the build. Keys are highlight.js names. */
const LAZY: Record<string, Loader> = {
  bash: () => import("highlight.js/lib/languages/bash"),
  c: () => import("highlight.js/lib/languages/c"),
  cpp: () => import("highlight.js/lib/languages/cpp"),
  csharp: () => import("highlight.js/lib/languages/csharp"),
  css: () => import("highlight.js/lib/languages/css"),
  diff: () => import("highlight.js/lib/languages/diff"),
  dockerfile: () => import("highlight.js/lib/languages/dockerfile"),
  go: () => import("highlight.js/lib/languages/go"),
  ini: () => import("highlight.js/lib/languages/ini"),
  java: () => import("highlight.js/lib/languages/java"),
  javascript: () => import("highlight.js/lib/languages/javascript"),
  json: () => import("highlight.js/lib/languages/json"),
  kotlin: () => import("highlight.js/lib/languages/kotlin"),
  lua: () => import("highlight.js/lib/languages/lua"),
  makefile: () => import("highlight.js/lib/languages/makefile"),
  php: () => import("highlight.js/lib/languages/php"),
  r: () => import("highlight.js/lib/languages/r"),
  ruby: () => import("highlight.js/lib/languages/ruby"),
  rust: () => import("highlight.js/lib/languages/rust"),
  scala: () => import("highlight.js/lib/languages/scala"),
  scss: () => import("highlight.js/lib/languages/scss"),
  swift: () => import("highlight.js/lib/languages/swift"),
  typescript: () => import("highlight.js/lib/languages/typescript"),
  xml: () => import("highlight.js/lib/languages/xml"),
};

/** Other names people write after a code fence. */
const ALIASES: Record<string, CodeLanguage> = {
  yml: "yaml",
  py: "python",
  python3: "python",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  console: "bash",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  tsx: "typescript",
  jsonc: "json",
  json5: "json",
  jsonl: "json",
  html: "xml",
  svg: "xml",
  "c++": "cpp",
  cc: "cpp",
  h: "c",
  hpp: "cpp",
  cs: "csharp",
  "c#": "csharp",
  golang: "go",
  rs: "rust",
  rb: "ruby",
  kt: "kotlin",
  toml: "ini",
  patch: "diff",
  docker: "dockerfile",
  make: "makefile",
};

/** File extensions that aren't already a language name or alias above. */
const EXTENSIONS: Record<string, CodeLanguage> = {
  pyi: "python",
  pyw: "python",
  bash: "bash",
  mts: "typescript",
  cts: "typescript",
  htm: "xml",
  xml: "xml",
  cxx: "cpp",
  hh: "cpp",
  kts: "kotlin",
  cfg: "ini",
  conf: "ini",
  mk: "makefile",
};

const FILE_NAMES: Record<string, CodeLanguage> = {
  dockerfile: "dockerfile",
  makefile: "makefile",
  gnumakefile: "makefile",
};

/** `record[key]`, but never something inherited (`constructor`, …). */
function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function resolve(name: string): CodeLanguage | null {
  const id = own(ALIASES, name) ?? name;
  return own(BUILT_IN, id) || own(LAZY, id) ? id : null;
}

/**
 * Map the language named after a code fence (```` ```py ````) to one wyde
 * can color, or null to leave the block as plain text. Case-insensitive.
 */
export function languageForFence(
  name: string | undefined
): CodeLanguage | null {
  return name ? resolve(name.toLowerCase()) : null;
}

/** The language to color a file as, from its name. Null means plain text. */
export function languageForPath(path: string): CodeLanguage | null {
  const base = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  const byName = own(FILE_NAMES, base);
  if (byName) return byName;
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return null;
  const ext = base.slice(dot + 1);
  return own(EXTENSIONS, ext) ?? resolve(ext);
}

/**
 * highlight.js scopes → wyde's token types (the `tok-*` classes in
 * styles.css). Scopes mapped to `plain` stop an enclosing color showing
 * through — the `${…}` inside a template string, say. Scopes not listed
 * take the color of whatever encloses them.
 */
const SCOPES: Record<string, string> = {
  keyword: "keyword",
  "selector-tag": "keyword",
  name: "keyword",
  doctag: "keyword",
  string: "string",
  regexp: "string",
  char: "string",
  link: "string",
  number: "number",
  symbol: "number",
  bullet: "number",
  comment: "comment",
  quote: "comment",
  literal: "boolean",
  attr: "key",
  attribute: "key",
  "selector-class": "key",
  "selector-id": "key",
  "selector-attr": "key",
  "selector-pseudo": "key",
  type: "type",
  built_in: "type",
  variable: "type",
  "template-variable": "type",
  title: "definition",
  section: "definition",
  meta: "decorator",
  addition: "addition",
  deletion: "deletion",
  subst: "plain",
  params: "plain",
  tag: "plain",
  punctuation: "plain",
  operator: "plain",
  property: "plain",
};

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#x27;": "'",
};

/**
 * Turn highlight.js's HTML output into flat tokens. That output is nothing
 * but nested `<span class="hljs-…">` around escaped text, so a small scanner
 * is enough — and going through tokens rather than injecting the HTML keeps
 * one rendering path, and one place that guarantees the text is unchanged.
 */
export function tokensFromHljsHtml(html: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  const stack: string[] = [];
  const pattern = /<span class="([^"]*)">|<\/span>|([^<]+)/g;
  for (let m = pattern.exec(html); m; m = pattern.exec(html)) {
    if (m[2] !== undefined) {
      const value = m[2].replace(
        /&(?:amp|lt|gt|quot|#x27);/g,
        (e) => ENTITIES[e]
      );
      let type = "plain";
      for (let i = stack.length - 1; i >= 0; i--) {
        // JSON's true / false / null arrive as a keyword inside a literal.
        if (stack[i] === "keyword" && stack[i - 1] === "literal") continue;
        const mapped = own(SCOPES, stack[i]);
        if (mapped) {
          type = mapped;
          break;
        }
      }
      const last = tokens[tokens.length - 1];
      if (last?.type === type) last.value += value;
      else tokens.push({ type, value });
    } else if (m[1] !== undefined) {
      // `hljs-title function_` → `title`
      stack.push(m[1].split(" ")[0].replace(/^hljs-/, ""));
    } else {
      stack.pop();
    }
  }
  return tokens;
}

/** Beyond this, highlight.js is slow enough to notice; show plain text. */
export const MAX_LAZY_HIGHLIGHT_CHARS = 300_000;

let hljs: HLJSApi | null = null;
const loaded = new Set<CodeLanguage>();
const loading = new Map<CodeLanguage, Promise<boolean>>();

/** Whether {@link tokenizeCode} can color `language` right now. */
export function isLanguageReady(language: CodeLanguage): boolean {
  return own(BUILT_IN, language) !== undefined || loaded.has(language);
}

/**
 * Fetch what's needed to color `language`. Resolves to false if it isn't a
 * language wyde knows or the code couldn't be loaded; never rejects.
 */
export function loadLanguage(language: CodeLanguage): Promise<boolean> {
  if (isLanguageReady(language)) return Promise.resolve(true);
  const loader = own(LAZY, language);
  if (!loader) return Promise.resolve(false);
  let job = loading.get(language);
  if (!job) {
    job = Promise.all([import("highlight.js/lib/core"), loader()])
      .then(([core, grammar]) => {
        hljs = core.default;
        hljs.registerLanguage(language, grammar.default);
        loaded.add(language);
        return true;
      })
      .catch(() => false)
      .finally(() => loading.delete(language));
    loading.set(language, job);
  }
  return job;
}

/**
 * Color `source`. Returns null when the language isn't loaded yet (see
 * {@link loadLanguage}), the text is too large, or anything went wrong —
 * callers then show the text plain.
 */
export function tokenizeCode(
  language: CodeLanguage,
  source: string
): CodeToken[] | null {
  const builtIn = own(BUILT_IN, language);
  if (builtIn) return builtIn(source);
  if (!hljs || !loaded.has(language)) return null;
  if (source.length > MAX_LAZY_HIGHLIGHT_CHARS) return null;
  try {
    const html = hljs.highlight(source, {
      language,
      ignoreIllegals: true,
    }).value;
    const tokens = tokensFromHljsHtml(html);
    // Never show text that differs from the file.
    return tokens.map((t) => t.value).join("") === source ? tokens : null;
  } catch {
    return null;
  }
}

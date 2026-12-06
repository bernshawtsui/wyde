/**
 * A small, dependency-free Python tokenizer for read-only syntax highlighting.
 *
 * Like {@link ./sqlHighlight} it is deliberately lenient: the worst failure
 * mode for a viewer is a token wearing the wrong color, never a crash or lost
 * text. The concatenation of every token's `value` always equals the input
 * exactly, so the rendered view is byte-for-byte the source.
 *
 * Highlighted: keywords, strings (all prefixes, single- and triple-quoted),
 * numbers, comments, `True` / `False` / `None`, decorators, and the name
 * being defined after `def` / `class`. Built-in functions and ordinary
 * names stay plain, as they do for SQL.
 */

export type PythonTokenType =
  | "keyword"
  | "string"
  | "number"
  | "comment"
  | "boolean"
  | "definition"
  | "decorator"
  | "plain";

export interface PythonToken {
  type: PythonTokenType;
  value: string;
}

// prettier-ignore
const KEYWORDS = new Set<string>([
  "and", "as", "assert", "async", "await", "break", "class", "continue",
  "def", "del", "elif", "else", "except", "finally", "for", "from", "global",
  "if", "import", "in", "is", "lambda", "nonlocal", "not", "or", "pass",
  "raise", "return", "try", "while", "with", "yield",
]);

const CONSTANTS = new Set<string>(["True", "False", "None"]);

/** String prefixes: r, b, u, f, t and the two-letter raw combinations. */
const STRING_PREFIX = /^(?:[rbuft]|r[bft]|[bft]r)$/i;

/** Hex / octal / binary, or decimal with optional fraction, exponent, `j`. */
const NUMBER =
  /(?:0[xX][0-9a-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|(?:\d[\d_]*(?:\.(?:\d[\d_]*)?)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?[jJ]?)/y;

const IDENT_START = /[\p{L}_]/u;
const IDENT_CHAR = /[\p{L}\p{N}_]/u;

function isDigit(c: string | undefined): boolean {
  return c !== undefined && c >= "0" && c <= "9";
}

/**
 * Index just past the string literal whose opening quote is at `i`. Triple
 * quotes may span lines; an unterminated one runs to end of input. A plain
 * quote that is never closed ends at the end of its line.
 */
function skipString(src: string, i: number): number {
  const quote = src[i];
  const n = src.length;
  if (src[i + 1] === quote && src[i + 2] === quote) {
    let j = i + 3;
    while (j < n) {
      if (src[j] === "\\") {
        j += 2;
        continue;
      }
      if (src[j] === quote && src[j + 1] === quote && src[j + 2] === quote) {
        return j + 3;
      }
      j++;
    }
    return n;
  }
  let j = i + 1;
  while (j < n) {
    const c = src[j];
    if (c === "\\") {
      j += 2; // also steps over a backslash-newline continuation
      continue;
    }
    if (c === quote) return j + 1;
    if (c === "\n") return j;
    j++;
  }
  return n;
}

/**
 * `match`, `case` and `type` are only keywords in statement position, so
 * `match = re.match(...)` must stay plain. `rest` is the text from the word
 * to the end of its line.
 */
function isSoftKeyword(word: string, rest: string): boolean {
  if (word === "type")
    return /^type\s+[\p{L}_][\p{L}\p{N}_]*\s*(?:\[|=)/u.test(rest);
  if (word !== "match" && word !== "case") return false;
  const code = rest.replace(/\s+#.*$/, "").trimEnd();
  return /^(?:match|case)\s+\S/.test(code) && code.endsWith(":");
}

/**
 * Split Python `src` into a flat list of colored tokens. Runs that need no
 * color (whitespace, punctuation, operators, ordinary names) are coalesced
 * into `plain` tokens so the output stays compact.
 */
export function tokenizePython(src: string): PythonToken[] {
  const tokens: PythonToken[] = [];
  const n = src.length;
  let i = 0;
  let plainStart = 0;
  /** Start of the line `i` is on, for "first thing on the line" checks. */
  let lineStart = 0;
  /** Set after `def` / `class`: the next name is the one being defined. */
  let expectDefinition = false;

  const flushPlain = (end: number) => {
    if (end > plainStart) {
      tokens.push({ type: "plain", value: src.slice(plainStart, end) });
    }
  };
  const emit = (type: PythonTokenType, end: number) => {
    flushPlain(i);
    tokens.push({ type, value: src.slice(i, end) });
    i = end;
    plainStart = end;
  };
  const firstOnLine = () => src.slice(lineStart, i).trim() === "";
  const endOfLine = () => {
    const nl = src.indexOf("\n", i);
    return nl < 0 ? n : nl;
  };

  while (i < n) {
    const c = src[i];

    if (c === "\n") {
      i++;
      lineStart = i;
      continue;
    }

    if (c === "#") {
      emit("comment", endOfLine());
      continue;
    }

    if (c === '"' || c === "'") {
      const end = skipString(src, i);
      emit("string", end);
      // A triple-quoted string can end on a later line.
      const lastNewline = src.lastIndexOf("\n", end - 1);
      if (lastNewline >= lineStart) lineStart = lastNewline + 1;
      continue;
    }

    // `@name.attr` at the start of a line. Elsewhere `@` is matrix multiply.
    if (c === "@" && firstOnLine()) {
      let j = i + 1;
      while (j < n && (IDENT_CHAR.test(src[j]) || src[j] === ".")) j++;
      if (j > i + 1) {
        emit("decorator", j);
        continue;
      }
    }

    // Numeric literal. Guard against the digits inside a name (`col2`).
    const prev = i > 0 ? src[i - 1] : "";
    if (
      (isDigit(c) || (c === "." && isDigit(src[i + 1]))) &&
      !IDENT_CHAR.test(prev)
    ) {
      NUMBER.lastIndex = i;
      const match = NUMBER.exec(src);
      if (match && match[0].length > 0) {
        emit("number", i + match[0].length);
        continue;
      }
    }

    if (IDENT_START.test(c)) {
      let j = i + 1;
      while (j < n && IDENT_CHAR.test(src[j])) j++;
      const word = src.slice(i, j);
      const next = src[j];

      // A string prefix glued to its quote, e.g. f"…", rb'…'.
      if ((next === '"' || next === "'") && STRING_PREFIX.test(word)) {
        const end = skipString(src, j);
        emit("string", end);
        const lastNewline = src.lastIndexOf("\n", end - 1);
        if (lastNewline >= lineStart) lineStart = lastNewline + 1;
        continue;
      }

      if (expectDefinition) {
        expectDefinition = false;
        emit("definition", j);
        continue;
      }

      // `obj.class_` style attribute access is never a keyword.
      const isAttribute = prev === ".";
      if (!isAttribute && KEYWORDS.has(word)) {
        expectDefinition = word === "def" || word === "class";
        emit("keyword", j);
        continue;
      }
      if (!isAttribute && CONSTANTS.has(word)) {
        emit("boolean", j);
        continue;
      }
      if (
        !isAttribute &&
        firstOnLine() &&
        isSoftKeyword(word, src.slice(i, endOfLine()))
      ) {
        emit("keyword", j);
        continue;
      }

      // Ordinary names stay part of the pending plain run.
      i = j;
      continue;
    }

    // Anything else between `def` and the name (there shouldn't be anything
    // but spaces) cancels the expectation, so a typo can't mis-color later.
    if (c !== " " && c !== "\t" && c !== "\\") expectDefinition = false;
    i++;
  }

  flushPlain(n);
  return tokens;
}

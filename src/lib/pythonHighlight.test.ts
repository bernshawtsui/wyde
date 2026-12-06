import { describe, expect, it } from "vitest";
import { tokenizePython, type PythonToken } from "./pythonHighlight";

/** Tokens of a given type, in order. */
const of = (toks: PythonToken[], type: PythonToken["type"]) =>
  toks.filter((t) => t.type === type).map((t) => t.value);

/** The core invariant: tokens always reconstruct the exact input. */
const joined = (toks: PythonToken[]) => toks.map((t) => t.value).join("");

describe("tokenizePython", () => {
  it("reconstructs the input exactly for every case", () => {
    for (const src of [
      "",
      "\n",
      "x = 1",
      "# just a comment",
      "def f(a, b=2):\n    return a + b\n",
      'print("unterminated\nnext = 1',
      '"""docstring never closed\nstill inside',
      "s = 'it\\'s'\nt = r'\\d+'\n",
      "@decorator\nclass A(B):\n\tpass\r\n",
      "名前 = 'ユニコード'  # コメント",
      "a = b @ c\nx = [1, 2.5, .5, 0x_FF, 1e-3, 3j]\n",
      "\\\n@@@ ((( ''' ",
    ]) {
      expect(joined(tokenizePython(src))).toBe(src);
    }
  });

  it("highlights keywords but not names that merely contain them", () => {
    const t = tokenizePython(
      "for item in items:\n    if not item.is_valid: continue\nimportant = format_in(x)"
    );
    expect(of(t, "keyword")).toEqual(["for", "in", "if", "not", "continue"]);
  });

  it("treats True, False and None as constants", () => {
    const t = tokenizePython("ok = True if x is None else False\nNoneType = 1");
    expect(of(t, "boolean")).toEqual(["True", "None", "False"]);
    expect(of(t, "keyword")).toEqual(["if", "is", "else"]);
  });

  it("does not color keywords used as attribute names", () => {
    const t = tokenizePython("node.class_ = obj.import\nx.None");
    expect(of(t, "keyword")).toEqual([]);
    expect(of(t, "boolean")).toEqual([]);
  });

  it("marks the name being defined after def and class", () => {
    const t = tokenizePython(
      "class Loader(Base):\n    async def load_rows(self, def_name):\n        pass"
    );
    expect(of(t, "definition")).toEqual(["Loader", "load_rows"]);
    expect(of(t, "keyword")).toEqual(["class", "async", "def", "pass"]);
  });

  it("colors comments to end of line, but not # inside strings", () => {
    const t = tokenizePython(
      "x = 1  # trailing\nurl = 'http://a/#frag'\n# own line"
    );
    expect(of(t, "comment")).toEqual(["# trailing", "# own line"]);
    expect(of(t, "string")).toEqual(["'http://a/#frag'"]);
  });

  it("handles quotes, escapes and every string prefix", () => {
    const t = tokenizePython(
      "a = 'it\\'s'\nb = \"say \\\"hi\\\"\"\nc = f\"{x!r}\"\nd = rb'\\x00'\ne = Rf'{y}'\nf = u''"
    );
    expect(of(t, "string")).toEqual([
      "'it\\'s'",
      '"say \\"hi\\""',
      'f"{x!r}"',
      "rb'\\x00'",
      "Rf'{y}'",
      "u''",
    ]);
  });

  it("does not mistake an ordinary name before a quote for a prefix", () => {
    const t = tokenizePython("label'x'\nbar\"y\"");
    expect(of(t, "string")).toEqual(["'x'", '"y"']);
  });

  it("keeps triple-quoted strings together across lines", () => {
    const src =
      'def f():\n    """Doc with a \' quote, a # hash\n    and def keywords."""\n    return 1';
    const t = tokenizePython(src);
    expect(of(t, "string")).toEqual([
      '"""Doc with a \' quote, a # hash\n    and def keywords."""',
    ]);
    expect(of(t, "keyword")).toEqual(["def", "return"]);
    expect(of(t, "comment")).toEqual([]);
  });

  it("ends an unterminated plain string at the end of its line", () => {
    const t = tokenizePython("x = 'oops\ny = 2");
    expect(of(t, "string")).toEqual(["'oops"]);
    expect(of(t, "number")).toEqual(["2"]);
  });

  it("recognizes the number forms, and not digits inside names", () => {
    const t = tokenizePython(
      "a = [0, 42, 1_000, 3.14, .5, 1e-9, 2.5E+3, 0xFF, 0o17, 0b1010, 4j]\ncol2 = v1_0"
    );
    expect(of(t, "number")).toEqual([
      "0",
      "42",
      "1_000",
      "3.14",
      ".5",
      "1e-9",
      "2.5E+3",
      "0xFF",
      "0o17",
      "0b1010",
      "4j",
    ]);
  });

  it("does not swallow a method call after an integer-looking attribute", () => {
    const t = tokenizePython("n = 1.real\nm = row[1].name");
    expect(of(t, "number")).toEqual(["1.", "1"]);
    expect(joined(t)).toBe("n = 1.real\nm = row[1].name");
  });

  it("colors decorators, including dotted ones, but not matrix multiply", () => {
    const t = tokenizePython(
      "@property\n    @app.route('/x', methods=['GET'])\ndef f(): return a @ b"
    );
    expect(of(t, "decorator")).toEqual(["@property", "@app.route"]);
    expect(of(t, "definition")).toEqual(["f"]);
  });

  it("treats match / case / type as keywords only in statement position", () => {
    const t = tokenizePython(
      "match command:\n    case ['go', where]:  # move\n        pass\n    case _:\n        pass\ntype Pair[T] = tuple[T, T]"
    );
    expect(of(t, "keyword")).toEqual([
      "match",
      "case",
      "pass",
      "case",
      "pass",
      "type",
    ]);
    const plain = tokenizePython(
      "match = re.match(p, s)\ncase = 1\ntype(x)\nprint(type)"
    );
    expect(of(plain, "keyword")).toEqual([]);
  });

  it("finds decorators and comments on lines after a multi-line string", () => {
    const t = tokenizePython('x = """a\nb"""\n@cached\ndef g(): pass');
    expect(of(t, "decorator")).toEqual(["@cached"]);
    expect(of(t, "definition")).toEqual(["g"]);
  });
});

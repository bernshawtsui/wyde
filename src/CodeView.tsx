import { renderCodeTokens } from "./CodeTokens";
import { useCodeTokens } from "./hooks/useCodeTokens";
import { languageForPath } from "./lib/highlight";

interface CodeViewProps {
  /** Non-markdown tab kind. `binary` shows a placeholder instead of content. */
  kind: "sql" | "yaml" | "python" | "text" | "binary";
  /** Raw file text. Empty for binary files. */
  source: string;
  /** Absolute path: names the file, and picks the language for `text`. */
  path: string;
}

/**
 * Renders a non-markdown file. Text is shown verbatim in a preformatted
 * block; files in a language wyde knows additionally get syntax coloring in
 * a fixed dark panel; binary files get a friendly "can't display" placeholder.
 * The outer `.content` element that hosts this (in TabContent) is what
 * find-in-page searches, so the raw text here is searchable for free.
 */
export function CodeView({ kind, source, path }: CodeViewProps) {
  // `sql` / `yaml` / `python` name their language; other text files are
  // recognised by extension (.json, .ts, .sh, Dockerfile…).
  const language =
    kind === "binary" ? null : kind === "text" ? languageForPath(path) : kind;
  // Colored files also get the dark panel — once the language has loaded.
  const tokens = useCodeTokens(language, source);

  if (kind === "binary") {
    const name = path.slice(path.lastIndexOf("/") + 1) || path;
    return (
      <div className="raw-binary">
        <p className="raw-binary-title">Can’t display “{name}”</p>
        <p className="muted">
          This file isn’t UTF-8 text (it looks binary). Open it in another app
          to view it.
        </p>
      </div>
    );
  }

  const className = tokens
    ? `code-view code-view-highlighted code-view-${language}`
    : "code-view";

  return (
    <pre className={className}>
      <code>{tokens ? renderCodeTokens(tokens) : source}</code>
    </pre>
  );
}

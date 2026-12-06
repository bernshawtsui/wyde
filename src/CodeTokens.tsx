import type { ReactNode } from "react";
import type { CodeToken } from "./lib/highlight";

/**
 * Turn tokens into React children: colored `<span class="tok tok-…">` runs
 * with plain text in between. The rendered text is exactly the source, so
 * selection, copy and find-in-page see the code unchanged.
 */
export function renderCodeTokens(tokens: readonly CodeToken[]): ReactNode[] {
  return tokens.map((t, i) =>
    t.type === "plain" ? (
      t.value
    ) : (
      <span key={i} className={`tok tok-${t.type}`}>
        {t.value}
      </span>
    )
  );
}

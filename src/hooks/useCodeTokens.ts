import { useEffect, useMemo, useState } from "react";
import {
  isLanguageReady,
  loadLanguage,
  tokenizeCode,
  type CodeLanguage,
  type CodeToken,
} from "../lib/highlight";

/**
 * Tokens for coloring `source` as `language`, or null to show it plain.
 * Languages that load on demand return null for the first render or two and
 * then the colored tokens; once loaded they're available immediately.
 */
export function useCodeTokens(
  language: CodeLanguage | null,
  source: string
): CodeToken[] | null {
  const [, setLoadedCount] = useState(0);
  const ready = language !== null && isLanguageReady(language);

  useEffect(() => {
    if (language === null || ready) return;
    let live = true;
    void loadLanguage(language).then((ok) => {
      if (live && ok) setLoadedCount((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [language, ready]);

  return useMemo(
    () => (language !== null && ready ? tokenizeCode(language, source) : null),
    [language, ready, source]
  );
}

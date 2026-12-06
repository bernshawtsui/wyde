import { readStateFile, writeStateFile } from "../fs";
import {
  applyPatch,
  emptySession,
  isEmptyPatch,
  mergePatches,
  parseSession,
  type Session,
  type SessionPatch,
} from "./session";

/** How long changes are gathered before one write. */
const SAVE_DELAY_MS = 400;

export interface SessionStore {
  /** Read the stored session. Never rejects; a bad file reads as empty. */
  load(): Promise<Session>;
  /** The session as this window knows it, including unsaved changes. */
  current(): Session;
  /** Record a change and schedule a save. */
  update(patch: SessionPatch): void;
  /** Write any pending changes now. Never rejects. */
  flush(): Promise<void>;
}

/**
 * The session as one window sees it. Each window keeps only the changes it
 * made; a save re-reads the file, applies those on top and writes the result
 * back, so windows saving different folders or files don't erase each other.
 * When two change the very same entry, the later save wins.
 */
export function createSessionStore(): SessionStore {
  let known: Session = emptySession();
  let pending: SessionPatch = {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing: Promise<void> = Promise.resolve();

  async function read(): Promise<Session> {
    try {
      return parseSession(await readStateFile());
    } catch {
      return emptySession();
    }
  }

  function flush(): Promise<void> {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (isEmptyPatch(pending)) return writing;
    const patch = pending;
    pending = {};
    writing = writing.then(async () => {
      try {
        const next = applyPatch(await read(), patch);
        await writeStateFile(JSON.stringify(next, null, 1));
        // Changes made while this was being written stay on top.
        known = applyPatch(next, pending);
      } catch (e) {
        // Remembering state is a convenience: failing must not break reading.
        console.warn("wyde: could not save session", e);
      }
    });
    return writing;
  }

  return {
    async load() {
      known = applyPatch(await read(), pending);
      return known;
    },
    current: () => known,
    update(patch) {
      known = applyPatch(known, patch);
      pending = mergePatches(pending, patch);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void flush();
      }, SAVE_DELAY_MS);
    },
    flush,
  };
}

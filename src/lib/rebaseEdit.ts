/** One contiguous replacement: `before[start, end)` becomes `text`. */
export interface Splice {
  start: number;
  end: number;
  text: string;
}

/** The smallest single splice that turns `before` into `after`. */
export function diffSplice(before: string, after: string): Splice {
  const max = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < max && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < max - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix++;
  }
  return {
    start: prefix,
    end: before.length - suffix,
    text: after.slice(prefix, after.length - suffix),
  };
}

/**
 * Carry an in-app edit over to a file that changed on disk while the edit
 * was being made.
 *
 * `base` is what the editor was showing, `next` is `base` with the user's
 * edit applied, and `disk` is what the file holds now. If the user's edit
 * and the outside change touch separate parts of the text, the result is
 * `disk` with the user's edit applied on top — both changes survive.
 * Returns `null` when they overlap (or sit directly against each other),
 * because then there is no safe way to combine them.
 */
export function rebaseEdit(
  base: string,
  next: string,
  disk: string
): string | null {
  if (disk === base) return next;
  if (next === base) return disk;
  const mine = diffSplice(base, next);
  const theirs = diffSplice(base, disk);
  if (mine.end < theirs.start) {
    // Everything up to the outside change is unmoved.
    return disk.slice(0, mine.start) + mine.text + disk.slice(mine.end);
  }
  if (mine.start > theirs.end) {
    const shift = disk.length - base.length;
    return (
      disk.slice(0, mine.start + shift) +
      mine.text +
      disk.slice(mine.end + shift)
    );
  }
  return null;
}

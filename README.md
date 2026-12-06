<p align="center">
  <img src="assets/wyde-logo-with-name.png" alt="wyde" width="220">
</p>

<p align="center">
  A native macOS markdown viewer for wide tables.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#features">Features</a> ·
  <a href="#keyboard-shortcuts">Shortcuts</a> ·
  <a href="#current-limitations">Limitations</a>
</p>

<p align="center">
  <img src="assets/demo-1.gif" alt="Demo: dragging the column dividers of a rendered markdown table inside wyde to make a wide table readable" width="780">
</p>

wyde renders markdown tables as real tables laid out for reading:
columns fit their content, the header stays pinned while you scroll,
and you can resize, sort and edit cells in place. Nothing about how a
table is displayed is ever written into the file, and an edit rewrites
only the cell you changed — the rest of the file stays byte-identical,
so `git diff` and other tools see no churn.

## At a glance

- **Tables that fit.** Columns size themselves to their content and use
  the full width of the pane. The header row stays pinned and the first
  column stays frozen while you scroll.
- **Resize, sort, and read row by row** — all without changing the
  file.
- **Edit in place.** Double-click a cell, paragraph, heading or list
  item. Only that block is rewritten on disk.
- **Picks up where you left off.** The folder, tabs, reading position
  and column widths are there when you come back.
- **Easy to get around.** Quick open (⌘P), an outline of headings,
  back / forward, find in document, and a split view.
- **More than tables.** Syntax-highlighted code, Mermaid diagrams,
  images, and light and dark themes.

## Why I built this

In my current job, we are all-in AI, and we've been working a lot with
Andrej Karpathy's idea of LLM-managed knowledge base. As a result, we
have a lot of AI-generated files in markdown — schema definitions, ETL
mappings, comparison matrices, decision logs — and the moment a table
gets more than four or five columns, every markdown editor I've tried
becomes painful to use. Obsidian, Typora, VS Code, Mark Text — they
all treat tables like punishment.

The fundamental problem is that markdown's plain-text format has **no
concept of column width**. Editors deal with this in one of two
unhappy ways:

- _Ignore it._ The table renders with all columns squashed together;
  long content wraps awkwardly or gets cut off; you can't read what's
  in front of you.
- _Pad the source with whitespace_ to "fix" rendering. This produces
  noisy diffs, fights automated tools that touch the same file, and
  makes `git blame` useless.

wyde takes a third path: **column width is purely a display concern,
kept outside the file.** Drag a column wider, read your table
comfortably, close the file. The `.md` on disk never gets touched.
wyde remembers the widths in its own settings, so they're there next
time you open it — and the file stays pure markdown that every other
tool can read without surprise.

You also get **inline editing for cells, paragraphs, ATX headings, and
list items**. Double-click a cell or a paragraph, type, blur to
save. The diff on disk shows only the edited block; everything else
stays byte-identical.

---

## Install

**Requirements:** a Mac, Apple Silicon or Intel. wyde is developed and
tested on macOS 15 (Sequoia); older versions are untested.

Grab `wyde_*_universal.dmg` from the latest
[release](https://github.com/bernshawtsui/wyde/releases). One `.dmg`
works on Apple Silicon and Intel Macs.

1. Open the `.dmg` and drag **wyde** into `/Applications`.
2. Double-click **wyde** to launch. macOS will block it with
   "wyde cannot be opened because Apple cannot check it for malicious
   software" — this is expected (the build is unsigned, no Apple
   Developer certificate). Click **Done**.
3. Open **System Settings → Privacy & Security**, scroll down to
   the **Security** section, and click **Open Anyway** next to the
   message about wyde.
4. Try double-clicking wyde again. macOS will show a final
   confirmation dialog — click **Open**.

After this first launch the warning never reappears; subsequent
launches are normal double-clicks from the dock or Spotlight.

> **Power-user alternative** (skip the Settings round-trip): run
> `xattr -dr com.apple.quarantine /Applications/wyde.app` in Terminal
> once after copying the app. Same effect, no Gatekeeper dialog.

> **Why the extra steps?** On macOS 15 Sequoia and later, Apple
> removed the old "right-click → Open" shortcut for unsigned apps —
> the System Settings detour is the new official path for any app
> not signed with a paid Apple Developer ID.

---

## Features

### Wide tables

Real `<table>` elements, laid out for reading:

- **Columns size themselves to their content.** Short columns (ids,
  types, flags) take only what they need; long prose columns wrap at a
  comfortable width, grow into any spare room in the pane, and are
  squeezed a little when that is all it takes to avoid sideways
  scrolling.
- **Tables use the full pane width**, while prose keeps a readable line
  length.
- **Drag a column edge** to resize it; **double-click the edge** to fit
  that column to its content. Widths you set are remembered the next
  time you open the file, but never written into it. A **↔** button
  beside the table puts them back to automatic.
- **The header row stays pinned** to the top of the pane while you
  scroll down a long table.
- **The first column stays frozen** when a table is wider than the pane
  (as long as it's narrow enough not to crowd out the rest).
- **The horizontal scrollbar floats** at the bottom of the pane instead
  of waiting at the end of the table.
- **Click a column header to sort** by it: once for ascending, again
  for descending, a third time for the file's own order. Numbers sort
  as numbers, empty cells go last. Sorting only changes what you see.
- **One line per row.** The **≡** button beside a table clips long
  cells to a single line, so many more rows fit on screen. Remembered
  per table.
- **Open a row as a list of fields.** Hover a row and click the **⤢**
  handle to its left to read that row top to bottom — each column name
  with its value under it — in a panel beside the table. **↑** / **↓**
  step through rows, **Esc** closes.

### Inline editing

- **Cells, paragraphs, list items, and `#` headings** — double-click to
  edit the raw markdown. A single click or a drag just selects text, so
  copying out of a table works as you'd expect.
- **Enter** (or blur) saves; **Esc** cancels. In multiline blocks
  (paragraphs, list items), **Enter** inserts a newline and **⌘Enter**
  saves.
- Edits write back surgically — only the changed block is rewritten,
  so `git diff` stays clean.
- If another tool changed the file while you were typing, wyde keeps
  both changes when they touch different parts of the file. If they
  touch the same text, your edit is not saved and the app tells you,
  rather than overwriting the other change.

### Picks up where you left off

- Reopening wyde brings back the folder, the tabs and split you had,
  and where you were reading in each file. Every folder remembers its
  own tabs, so switching between folders does too.
- Column widths and the one-line setting are remembered per table, and
  follow a table when text around it changes.
- The start screen lists **recent folders**.
- None of this is stored in your folders. It lives in one file in
  wyde's own settings:
  `~/Library/Application Support/com.wyde.app/state.json`. Delete it to
  start fresh.

### Getting around

- **Quick open (⌘P).** Type a few letters of a file's name — `tabc`
  finds `TabContent.tsx` — and press Enter. Recent folders are in the
  same list.
- **Outline (⌘⇧O).** The document's headings beside it, with the
  section you're reading marked. Click one to jump there.
- **Back and forward (⌘[ / ⌘]).** After following a link, jumping from
  the outline or switching files, go back to where you were — to the
  same spot on the page. The **‹ ›** buttons in the top bar and a
  mouse's side buttons do the same.

### Tabs and split-screen

- Click a file in the sidebar to open it in a tab.
- Drag a tab to the **left** or **right** side of the window to open a
  second pane side-by-side. Drag a tab onto the other pane's tab bar
  to move it back.
- Each pane has its own active tab, scroll position, and find-bar.

### Find in document (⌘F)

- Opens a per-pane search bar at the top of the focused pane.
- All matches highlight yellow; the active match highlights orange and
  scrolls into view.
- Case-insensitive. **Enter** / **↓** = next, **Shift+Enter** / **↑** =
  previous, **Esc** closes the bar.
- A phrase is found even where formatting splits it — bold or a link
  mid-sentence, or syntax coloring in a code block — and across a line
  break inside a paragraph. Matches never span two blocks or table cells.

### Single files

- **⌥⌘O** (or **Open File…** on the start screen) opens files from
  anywhere, with or without a folder open. Dropping files on the
  window works too.
- With no folder open, click the folder name in the top bar to show
  the file's folder in the sidebar.
- wyde registers as a viewer for `.md` files without making itself the
  default, so it is offered under **Open With** in Finder. This is new
  and not yet well tested — please open an issue if it misbehaves.

### Text and code files

- The sidebar lists all non-hidden files in the selected folder.
- Right-click a sidebar file and choose **Reveal in Finder** to open its
  containing folder with the original file selected.
- Choose **Open with Default App** from the same menu to open the original
  file in its system-associated viewer or editor.
- Code files render in a dark code panel with syntax highlighting: SQL,
  YAML, Python, JavaScript / TypeScript, JSON, shell, HTML / XML, CSS /
  SCSS, Go, Rust, Java, Kotlin, Swift, C / C++, C#, Ruby, PHP, Scala,
  Lua, R, TOML / INI, diffs, Dockerfiles and Makefiles.
- Fenced code blocks in markdown get the same highlighting when labelled
  with one of those languages (` ```ts `, ` ```json `, ` ```bash `, …).
  Unlabelled blocks and other languages stay plain.
- Other UTF-8 text files render verbatim and remain searchable.
- Binary files show a placeholder instead of a decoding error.

### Images

- Open PNG, JPEG, GIF, WebP, SVG, AVIF, BMP, and ICO files directly from the
  sidebar for a read-only preview.
- Markdown images (`![alt](images/photo.png)`) and HTML `<img>` tags render
  inline. Relative paths resolve from the Markdown file's directory, including
  parent-directory paths and URL-encoded filenames.
- Absolute paths, `file://` URLs, HTTP(S) images, and image data URLs are
  supported. Embedded HTML is sanitized before rendering.
- Image previews refresh when the file changes; missing or unsupported images
  show an error message instead of disappearing.

### Document links

- Click a local link such as `[Design](design/spec.md)` to open it in a wyde
  tab. Paths resolve from the containing Markdown file, not the folder
  root. Parent paths, encoded filenames, and `file://` URLs are supported
  without rewriting your Markdown.
- Section links (`#details` or `other.md#details`) jump to matching headings
  or explicit HTML anchors. Already-open files reuse their existing tab.
- External URLs still open in your default browser with Cmd-click. Unsafe URL
  schemes are blocked, and the app never navigates away from your files.

### Mermaid diagrams

- Fenced ` ```mermaid ` blocks render as SVG with a toolbar for
  **zoom in / out / fit / reset**.
- **⌘-scroll** (or **Ctrl-scroll**) over a diagram zooms; drag to pan.

### Light and dark themes

- wyde follows the macOS appearance by default.
- Use the **theme menu** at the right of the top bar to pin **Light** or
  **Dark**, or go back to **Auto**. **⌘⇧L** flips between light and dark.
- The choice applies to every wyde window and is remembered across
  launches. Mermaid diagrams are redrawn to match.

### Frontmatter properties panel

YAML frontmatter is parsed and shown above the document as a
key/value panel; the raw frontmatter stays in the file untouched.

### Live file watcher

External edits to the open file refresh the view automatically
(deferred while you're mid-edit in a cell or block, then applied as
soon as you finish).

---

## Keyboard shortcuts

### Files and windows

| Shortcut | Action                           |
| -------- | -------------------------------- |
| **⌘O**   | Open folder                      |
| **⌥⌘O**  | Open file(s)                     |
| **⌘N**   | New empty window                 |
| **⌘B**   | Toggle sidebar                   |
| **⌘R**   | Reload the active file from disk |

### Getting around

| Shortcut                     | Action                                |
| ---------------------------- | ------------------------------------- |
| **⌘P**                       | Quick open: find a file by name       |
| **⌘⇧O**                      | Toggle the outline                    |
| **⌘[** / **⌘]**              | Back / forward                        |
| Click a local file link      | Open or activate its wyde tab         |
| **⌘+click** an external link | Open the link in your default browser |

### Tabs

| Shortcut           | Action                                   |
| ------------------ | ---------------------------------------- |
| **⌘W**             | Close the active tab in the focused pane |
| **⌘⇧]**            | Next tab                                 |
| **⌘⇧[**            | Previous tab                             |
| _drag tab to side_ | Open a split-screen pane                 |

### Find in document

| Shortcut           | Action                                                 |
| ------------------ | ------------------------------------------------------ |
| **⌘F**             | Open the find bar in the focused pane (or re-focus it) |
| **Enter** / **↓**  | Next match                                             |
| **⇧Enter** / **↑** | Previous match                                         |
| **Esc**            | Close the find bar                                     |

### Tables

| Shortcut                       | Action                           |
| ------------------------------ | -------------------------------- |
| _drag column edge_             | Resize that column               |
| _double-click column edge_     | Fit that column to its content   |
| _click column header_          | Sort by that column (view only)  |
| _hover a row, click **⤢**_     | Open the row as a list of fields |
| **↑** / **↓** in the row panel | Previous / next row              |
| **Esc** in the row panel       | Close it                         |

### Editing

| Shortcut             | Action                                       |
| -------------------- | -------------------------------------------- |
| _double-click cell_  | Edit a table cell                            |
| _double-click block_ | Edit a paragraph, list item, or `#` heading  |
| **Enter**            | Save (or insert newline in multiline blocks) |
| **⌘Enter**           | Save (multiline blocks only)                 |
| **Esc**              | Cancel the edit                              |

### Zoom, theme and diagrams

| Shortcut                    | Action                        |
| --------------------------- | ----------------------------- |
| **⌘+** / **⌘=**             | Zoom in                       |
| **⌘-**                      | Zoom out                      |
| **⌘0**                      | Reset zoom                    |
| **⌘⇧L**                     | Switch between light and dark |
| **⌘-scroll** over a diagram | Zoom a Mermaid diagram        |

---

## Current limitations

- **macOS only.** Distributed as an unsigned `.app`, so Gatekeeper
  blocks the first launch — see [Install](#install) for the one-time
  steps.
- **Read-only blocks.** Code blocks, blockquotes, horizontal rules,
  underlined (setext-style) headings (`Title\n=====`), HTML blocks, and
  YAML frontmatter aren't editable inside the app. Edit them in your
  normal editor; the file watcher refreshes the view automatically.
- **GFM tables only.** No support for alignment beyond what GFM offers.
- **Sorting is for reading only.** Clicking a column header reorders
  the rows on screen; the file keeps its own order.
- **One folder per window** (Obsidian-style). No multi-folder view
  inside a single window; ⌘N opens a new window for a different
  folder. Single files from anywhere can be opened alongside.
- **No code signing or auto-update.** Casual-share distribution; if you
  want notarization or in-app updates, that's a separate setup.
- **No prose WYSIWYG.** Editing prose means editing raw markdown source
  (so `**bold**` shows up in the textarea). If you'd rather see
  formatted text while editing, this isn't the tool.

---

## Building from source

If you want to compile wyde yourself (Mac toolchain required), see
[DEVELOPING.md](./DEVELOPING.md).

Maintainer release procedure lives in [RELEASING.md](./RELEASING.md).

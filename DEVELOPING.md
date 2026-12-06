# Developing wyde

## Prerequisites

- **Node 20+** (see [`.nvmrc`](./.nvmrc))
- **pnpm 9+** — install via `corepack enable && corepack prepare pnpm@9 --activate`,
  or `npm install -g pnpm` if you prefer
- **Rust toolchain** — install via [rustup](https://rustup.rs)

## Quickstart

```bash
pnpm install
pnpm dev
```

`pnpm dev` boots Tauri's dev process: Vite serves the React app on
`http://localhost:5173`, and `cargo run` launches the native window
pointing at it.

The first launch downloads and compiles ~370 Rust crates and takes
several minutes. Subsequent launches are seconds.

Edits to `src/` hot-reload via Vite. Edits to `src-tauri/` trigger a
Rust rebuild.

## Scripts

| script           | what it does                                      |
| ---------------- | ------------------------------------------------- |
| `pnpm dev`       | start the Tauri dev process (Vite + native shell) |
| `pnpm build`     | type-check and build the web bundle into `dist/`  |
| `pnpm tauri …`   | passthrough to the Tauri CLI (`pnpm tauri build`) |
| `pnpm lint`      | ESLint over `src/`                                |
| `pnpm format`    | Prettier write across the repo                    |
| `pnpm typecheck` | `tsc --noEmit`                                    |

For release-build commands (`pnpm dist`, tag-driven CI), see
[RELEASING.md](./RELEASING.md).

## Project layout

```
src/                    React app
  App.tsx               Top-level component
  hooks/                Reusable effects (drag-drop, watcher, shortcuts, …)
  lib/                  Pure helpers (error formatting)
  Sidebar.tsx           File tree + resize handle
  ResizableTable.tsx    Column-resize wrapper for <table>
  EditableCell.tsx      Click-to-edit <td>
  EditableBlock.tsx     Double-click-to-edit paragraphs / headings / list items
  MermaidBlock.tsx      Renders ```mermaid``` fenced blocks as SVG diagrams
  ImageView.tsx         Local/remote inline images + standalone image previews
  DocumentLink.tsx      Local-file navigation + external link handling
  Properties.tsx        YAML frontmatter "Properties" panel
  markdown-edit.ts      Surgical AST cell + block replacement
  frontmatter.ts        YAML frontmatter parser
  fs.ts                 Tauri filesystem adapter
  lib/imageSource.ts    Document-relative image URL resolution
  lib/fileContextMenu.ts  Native sidebar menu for Finder and default-app opening
  lib/documentLink.ts   Document-relative link resolution + scheme validation
  lib/documentAnchors.ts  In-tab heading and HTML anchor navigation
  lib/session.ts        Shape of the saved session; parse / merge / trim (pure)
  lib/sessionStore.ts   Debounced read-merge-write of the session file
  lib/readingPosition.ts  Scroll position as "which block, how far through"
  lib/tableKey.ts       Stable per-table keys from header text (rehype plugin)
  lib/tableSort.ts      Row ordering for click-to-sort
  lib/highlight.ts      Language lookup; built-in + lazily loaded highlighting
  lib/fuzzy.ts          Fuzzy matching for quick open
  lib/paneWidth.ts      Publishes each tab's width to CSS as --pane-width
  lib/openedFiles.ts    Files handed over by macOS (Finder, Dock)
  Outline.tsx           Heading list beside the document
  QuickOpen.tsx         ⌘P file picker
  RowPanel.tsx          One table row shown as a list of fields
  styles.css            All app styling
src-tauri/              Rust shell + Tauri config + capabilities
assets/                 Source assets (logo)
```

## Testing

The repo uses **Vitest** + **React Testing Library** + **happy-dom**.
Tests live next to the code they cover, named `*.test.ts(x)`.

```bash
pnpm test          # one-shot run
pnpm test:watch    # re-run on save
pnpm test:coverage # text + HTML coverage report
```

### What's covered

- **Pure functions** — `markdown-edit.ts` (surgical-write contract:
  cell escaping, splice byte-stability, block edits, etc.),
  `frontmatter.ts` (YAML parse / malformed input handling),
  `lib/error.ts`.
- **Components without Tauri deps** — `Sidebar`, `Properties`,
  `ResizableTable` (rendered-edge alignment, zoom-aware dragging, reflow and
  hidden-table measurement, observer cleanup, and commit-on-drop),
  `EditableCell`, `EditableBlock` (ATX guard, sublist guard,
  Cmd+Enter behavior), `TabBar`.
- **Pure hooks** — `useZoom`, `useGlobalShortcuts`.
- **Images** — path resolution, file classification, image load failures and
  refreshes, sanitized HTML images, and source-offset preservation through the
  `TabContent` rendering pipeline. `fs.ts`'s image/text classification is tested
  with a mocked filesystem boundary.
- **Document links** - relative/file URL resolution, safe external schemes,
  section anchors, tab reuse, concurrent loads, and originating-pane routing.
  `App.test.tsx` exercises the real components with mocked native boundaries.
- **Sidebar context menus** - right-click file targeting, native menu lifecycle,
  Finder reveal and default-app calls, opener permissions, and visible errors,
  with the Tauri boundary mocked.
- **Session** - `lib/session.ts` and `lib/sessionStore.ts` (damaged files,
  merging with another window's save, trimming, failed writes), and
  `App.session.test.tsx` for restore, single files, back / forward, quick open
  and multi-window restore against an in-memory state file.
- **Table tools, outline, quick open, highlighting** - `TableTools.test.tsx`,
  `Outline.test.tsx`, `QuickOpen.test.tsx`, `lib/highlight.test.ts` (which
  loads real highlight.js grammars).

### What's NOT covered (intentional)

- **Tauri-dependent hooks**: `useFileWatcher`, `useFolderFiles`,
  `useDragDropFolder`. They wrap `@tauri-apps/plugin-fs` /
  `@tauri-apps/api/webview`. Mocking those would test our mocks; real
  coverage needs an E2E setup (`tauri-driver` + WebDriver) which is
  out of scope here.
- **Native `fs.ts` operations** — the real filesystem and watchers still need
  E2E coverage; unit tests only cover the loading/classification branch.
- **Full native window flow** - link orchestration is covered with mocked
  Tauri APIs; actual webview navigation and native dialogs still need E2E coverage.
- **Rust shell** — plugin registration plus a small queue for files
  macOS asks the app to open. Not unit-tested.
- **Layout-dependent behavior** — happy-dom does no layout, so reading
  position, column fitting and anything that depends on real sizes is
  tested against supplied geometry. Check such changes in WebKit itself
  (the app's WKWebView is Safari's engine, and differs from Chrome).

### Adding new tests

- Co-locate as `*.test.ts(x)` next to the source file.
- For pure functions: just import and assert.
- For components: render with `@testing-library/react`, drive with
  `@testing-library/user-event`, assert on observable behavior (text,
  attributes, callback invocations) — never on internal state.
- For hooks: `renderHook` from `@testing-library/react`, dispatch
  events on `window`, read `result.current`.
- If a component depends on a Tauri API, prefer to test the
  Tauri-free helper underneath. If you must mock, use `vi.mock` on
  the import boundary.

### CI

Two workflows run on every push:

- `.github/workflows/ci.yml` — typecheck + lint + tests on
  `ubuntu-latest`. Runs on push to `main` and on PRs.
- `.github/workflows/release.yml` — runs the same three checks
  before `tauri build` so a regression fails fast (~30 s) instead of
  surfacing after the slow Rust compile.

## Surgical-write architecture

Cell and block edits never re-serialize the whole document. Instead:

1. The mdast parser preserves byte offsets (`position.start.offset` /
   `position.end.offset`) for every node, including table cells and
   block-level elements.
2. `applyCellEdit` (cells) and `applyBlockEdit` (paragraphs / list
   items / ATX headings) splice the new content into exactly that byte
   range.
3. Everything outside the edited range is byte-identical to the
   original source. `git diff` shows only the line(s) the user
   actually changed.

This keeps the file format pure markdown — no editor-injected
whitespace padding, no reformatting on save, no fights with other
tools editing the same file.

## Tauri-specific notes

- **Table resizers** give the table a definite width for fixed layout and
  measure header-cell edges rather than adding requested column widths.
  A `ResizeObserver` tracks the table and its columns; DOM rectangles and
  pointer deltas must be converted out of CSS `zoom` before use as local widths.

- **fs scope** is set to `**` in
  [`src-tauri/capabilities/default.json`](./src-tauri/capabilities/default.json).
  Single-user local app; the user is opening their own files. Tighten
  if redistributing.
- **Local images** use `convertFileSrc()` and Tauri's asset protocol, enabled
  in `tauri.conf.json` with the same `**` scope. Keep the `protocol-asset` Cargo
  feature enabled. Relative image paths resolve from the containing Markdown
  file, not the folder root or the Vite server.
- **Multi-window** uses `WebviewWindow` from `@tauri-apps/api`. Each
  window is an independent React tree (independent folder, file list,
  watcher state).
- **Session state** lives in one file, `state.json`, in the app data
  directory (`~/Library/Application Support/com.wyde.app/`) — never in
  the user's folders. Every window shares it: a window keeps only its
  own pending changes, and a save re-reads the file, applies them and
  writes the result to a temporary file that is renamed into place
  (`fs:allow-mkdir`, `fs:allow-rename`). Saves are debounced and flushed
  on blur and on close. It stores paths and view settings only, never
  file contents. Windows are saved under their labels; on a fresh launch
  the `main` window adopts one entry and reopens the rest under new
  labels. A window closed while others remain removes its entry
  (`core:window:allow-destroy` is needed for `onCloseRequested`).
- **Files opened from Finder** arrive as `RunEvent::Opened` in
  `src-tauri/src/lib.rs`, which queues the paths and emits `wyde:opened`;
  whichever window takes the queue (`take_opened_files`) opens them. The
  `.md` association in `tauri.conf.json` (`bundle.fileAssociations`) only
  exists in a built `.app`, not under `pnpm dev`.
- **No CSS container queries on `.content`.** In the WebKit shipped with
  macOS 15, nodes added inside a size container are skipped for one
  layout pass; the page is momentarily shorter and a scroll position
  near its end is lost for good (this broke restoring the reading
  position when code blocks were colored after first paint). The pane
  width is published by script as `--pane-width` instead
  (`lib/paneWidth.ts`).
- **Syntax highlighting** for SQL, YAML and Python is built in; other
  languages load a highlight.js grammar on first use (each is its own
  small chunk in the build). To add one, add it to `LAZY` in
  `lib/highlight.ts`.
- **File watcher** uses `@tauri-apps/plugin-fs`'s `watch()` with a
  50 ms debounce. macOS fires multiple events per save; the debounce
  coalesces them.
- **External link clicks** intentionally `preventDefault` so the
  webview never navigates away. Cmd+click opens via
  `@tauri-apps/plugin-opener`.
- **Local link clicks** use the tab loader, with paths resolved relative to the
  source document. Their `href` is an encoded `file://` URL, never a Vite route.
  Do not serve document files from Vite's `public/` directory or rewrite links
  to `localhost`; the same routing works in dev and packaged builds.
- **Sidebar context menus** use Tauri's native `Menu.popup()` and the opener
  plugin's `revealItemInDir()` and `openPath()`. `core:default` and
  `opener:default` cover menus and Finder reveal; a scoped
  `opener:allow-open-path` permits local paths with the system default app only,
  not arbitrary application overrides. Menus are released after dismissal on macOS.

## Why pnpm

Earlier the project used `npm`, but the GitHub Actions macOS runners
shipped with two consecutive broken npm versions (silent-failure
[#7672](https://github.com/npm/cli/issues/7672) on Node 20, and a
corrupt bundled npm on Node 22). pnpm has its own resolver/installer
and isn't affected; tauri-action auto-detects pnpm from
`pnpm-lock.yaml`.

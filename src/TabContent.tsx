import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import ReactMarkdown, {
  defaultUrlTransform,
  type Components,
  type ExtraProps,
} from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import { renderCodeTokens } from "./CodeTokens";
import { CodeView } from "./CodeView";
import { DocumentLink } from "./DocumentLink";
import { EditableBlock, type EditableBlockTag } from "./EditableBlock";
import { EditableCell } from "./EditableCell";
import { DocumentImage, ImageView } from "./ImageView";
import { MermaidBlock } from "./MermaidBlock";
import { Properties } from "./Properties";
import { ResizableTable } from "./ResizableTable";
import { extractFrontmatter } from "./frontmatter";
import { scrollToDocumentHash } from "./lib/documentAnchors";
import { resolveDocumentLink } from "./lib/documentLink";
import { languageForFence } from "./lib/highlight";
import type { TabKind } from "./lib/fileType";
import { syncPaneWidth } from "./lib/paneWidth";
import { holdPosition, readPosition } from "./lib/readingPosition";
import type { ReadingPosition, TableView } from "./lib/session";
import { rehypeTableKeys } from "./lib/tableKey";
import { useCodeTokens } from "./hooks/useCodeTokens";
import { useFileWatcher } from "./hooks/useFileWatcher";
import { applyBlockEdit, applyCellEdit } from "./markdown-edit";

const htmlSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    img: [...(defaultSchema.attributes?.img ?? []), "width", "height"],
  },
  protocols: {
    ...defaultSchema.protocols,
    href: [...(defaultSchema.protocols?.href ?? []), "file"],
    src: [...(defaultSchema.protocols?.src ?? []), "file", "data"],
  },
};

const REMARK_PLUGINS = [remarkGfm, remarkFrontmatter];
const REHYPE_PLUGINS: NonNullable<
  ComponentPropsWithoutRef<typeof ReactMarkdown>["rehypePlugins"]
> = [
  rehypeRaw,
  [rehypeSanitize, htmlSchema],
  // After sanitizing, which would strip the attribute this adds.
  rehypeTableKeys,
];

/** How long after the last scroll event a reading position is reported. */
const POSITION_REPORT_MS = 250;

/**
 * Everything the markdown element renderers below need from the tab they
 * belong to. It reaches them through context rather than closures so the
 * renderers can be module-level components with stable identities — React
 * then updates cells, blocks and diagrams in place instead of remounting
 * the whole document (and discarding in-progress edits, diagram pan/zoom,
 * measured column widths…) every time anything above re-renders.
 */
interface DocContextValue {
  path: string;
  source: string;
  revision: number | undefined;
  onCellCommit: (cellOffset: number, newValue: string) => void;
  onBlockCommit: (start: number, end: number, newSource: string) => void;
  onEditStart: () => void;
  onEditEnd: () => void;
  onOpenFile: (path: string, hash?: string) => void;
  onOpenUrl: (url: string) => void;
}

const DocContext = createContext<DocContextValue | null>(null);

function useDoc(): DocContextValue {
  const doc = useContext(DocContext);
  if (!doc) throw new Error("markdown renderer used outside TabContent");
  return doc;
}

/** Kept apart from DocContext so a column drag doesn't re-render every cell. */
interface TablesContextValue {
  tables: Record<string, TableView>;
  onTableChange: (tableKey: string, change: Partial<TableView>) => void;
}

const TablesContext = createContext<TablesContextValue>({
  tables: {},
  onTableChange: () => {},
});

function MdImage({
  src,
  alt,
  title,
  width,
  height,
}: ComponentPropsWithoutRef<"img">) {
  const doc = useDoc();
  return (
    <DocumentImage
      documentPath={doc.path}
      src={src}
      alt={alt}
      title={title}
      width={width}
      height={height}
      revision={doc.revision}
    />
  );
}

function MdLink({
  node: _node,
  ...rest
}: ComponentPropsWithoutRef<"a"> & ExtraProps) {
  const doc = useDoc();
  return (
    <DocumentLink
      {...rest}
      documentPath={doc.path}
      onOpenFile={doc.onOpenFile}
      onOpenUrl={doc.onOpenUrl}
    />
  );
}

function MdCode({
  node: _node,
  className,
  children,
  ...rest
}: ComponentPropsWithoutRef<"code"> & ExtraProps) {
  // react-markdown gives fenced code blocks a `language-X` class; inline
  // code has no such class. Route mermaid to its own renderer and color the
  // languages wyde has a tokenizer for; everything else falls through.
  const fence = /language-(\S+)/.exec(className ?? "")?.[1];
  const language = languageForFence(fence);
  const tokens = useCodeTokens(language, language ? String(children ?? "") : "");
  if (fence === "mermaid") {
    return <MermaidBlock source={String(children).replace(/\n$/, "")} />;
  }
  return (
    <code className={className} {...rest}>
      {tokens ? renderCodeTokens(tokens) : children}
    </code>
  );
}

function MdTable({
  node,
  children,
}: ComponentPropsWithoutRef<"table"> & ExtraProps) {
  const { tables, onTableChange } = useContext(TablesContext);
  // Set by rehypeTableKeys: follows the table's headers, not its position.
  const key = String(node?.properties?.dataTableKey ?? "");
  const view = tables[key];
  const handleWidths = useCallback(
    (widths: number[]) => onTableChange(key, { widths }),
    [onTableChange, key]
  );
  const resetWidths = useCallback(
    () => onTableChange(key, { widths: undefined }),
    [onTableChange, key]
  );
  const handleNowrap = useCallback(
    (nowrap: boolean) => onTableChange(key, { nowrap }),
    [onTableChange, key]
  );
  return (
    <ResizableTable
      widths={view?.widths}
      onWidthsChange={handleWidths}
      onWidthsReset={resetWidths}
      nowrap={view?.nowrap}
      onNowrapChange={handleNowrap}
    >
      {children}
    </ResizableTable>
  );
}

function MdCell(props: ComponentPropsWithoutRef<"td"> & ExtraProps) {
  const doc = useDoc();
  return (
    <EditableCell
      {...props}
      source={doc.source}
      onCommit={doc.onCellCommit}
      onEditStart={doc.onEditStart}
      onEditEnd={doc.onEditEnd}
    />
  );
}

function mdBlock(as: EditableBlockTag, multiline: boolean) {
  function MdBlock({
    node,
    children,
    id,
  }: { children?: ReactNode; id?: string } & ExtraProps) {
    const doc = useDoc();
    return (
      <EditableBlock
        as={as}
        id={id}
        multiline={multiline}
        node={node}
        source={doc.source}
        onCommit={doc.onBlockCommit}
        onEditStart={doc.onEditStart}
        onEditEnd={doc.onEditEnd}
      >
        {children}
      </EditableBlock>
    );
  }
  MdBlock.displayName = `MdBlock(${as})`;
  return MdBlock;
}

/** Stable for the life of the app — see DocContextValue for why. */
const MARKDOWN_COMPONENTS: Components = {
  img: MdImage,
  a: MdLink,
  code: MdCode,
  table: MdTable,
  td: MdCell,
  p: mdBlock("p", true),
  li: mdBlock("li", true),
  h1: mdBlock("h1", false),
  h2: mdBlock("h2", false),
  h3: mdBlock("h3", false),
  h4: mdBlock("h4", false),
  h5: mdBlock("h5", false),
  h6: mdBlock("h6", false),
};

export interface Tab {
  /** Absolute file path. Stable identity for the tab. */
  path: string;
  /**
   * How this file is rendered. Only `markdown` gets the editable table/block
   * pipeline; other kinds render read-only via CodeView or ImageView.
   */
  kind: TabKind;
  /** Current contents (in-memory; may be ahead of disk during a save). */
  source: string;
  /** Bumped on disk refresh so local image URLs don't reuse cached bytes. */
  revision?: number;
  /**
   * Where to scroll: to a heading / anchor (`hash`), or back to a remembered
   * reading position. A fresh id allows repeated clicks on the same section
   * to scroll again.
   */
  navigation?: { id: number; hash?: string; position?: ReadingPosition };
  /**
   * How each table is shown (dragged column widths, single-line rows),
   * keyed by table key — see `lib/tableKey`. Saved between launches.
   */
  tables: Record<string, TableView>;
}

interface TabContentProps {
  tab: Tab;
  isActive: boolean;
  /**
   * `base` is the source the edit was made against, so the writer can tell
   * whether the file changed on disk in the meantime.
   */
  onSourceCommit: (path: string, base: string, next: string) => void;
  onTableChange: (
    path: string,
    tableKey: string,
    change: Partial<TableView>
  ) => void;
  /** Reported shortly after the reader stops scrolling. */
  onPositionChange?: (path: string, position: ReadingPosition) => void;
  onEditStart: (path: string) => void;
  onEditEnd: (path: string) => void;
  onWatcherChange: (path: string) => void;
  onOpenFile: (path: string, hash?: string) => void;
  onOpenUrl: (url: string) => void;
}

/**
 * Renders one open file. Always mounted while the tab exists; uses
 * `display: none` when not active so per-tab state (column widths,
 * scroll position, in-progress cell edits) survives tab switches.
 */
export const TabContent = memo(function TabContent({
  tab,
  isActive,
  onSourceCommit,
  onTableChange,
  onPositionChange,
  onEditStart,
  onEditEnd,
  onWatcherChange,
  onOpenFile,
  onOpenUrl,
}: TabContentProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const handledNavigationRef = useRef<number | null>(null);
  const onWatcher = useCallback(
    () => onWatcherChange(tab.path),
    [onWatcherChange, tab.path]
  );
  useFileWatcher(tab.path, onWatcher);

  const isMarkdown = tab.kind === "markdown";
  const fm = useMemo(
    () => (isMarkdown ? extractFrontmatter(tab.source).fm : null),
    [isMarkdown, tab.source]
  );

  // Keep `--pane-width` equal to this tab's width (see lib/paneWidth).
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    syncPaneWidth(content);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => syncPaneWidth(content));
    observer.observe(content);
    return () => observer.disconnect();
  }, [tab.kind]);

  // Lets go of a restored reading position (see holdPosition).
  const releaseHoldRef = useRef<() => void>(() => {});
  useEffect(
    () => () => {
      releaseHoldRef.current();
      // So that React's development-only remount applies it afresh.
      handledNavigationRef.current = null;
    },
    []
  );

  // Before paint, so a restored tab never flashes at the top first.
  useLayoutEffect(() => {
    const navigation = tab.navigation;
    const content = contentRef.current;
    if (
      !isActive ||
      !navigation ||
      !content ||
      handledNavigationRef.current === navigation.id
    ) {
      return;
    }
    handledNavigationRef.current = navigation.id;
    releaseHoldRef.current();
    if (navigation.position) {
      releaseHoldRef.current = holdPosition(content, navigation.position);
    } else if (isMarkdown && navigation.hash !== undefined) {
      scrollToDocumentHash(content, navigation.hash);
    }
  }, [isActive, isMarkdown, tab.navigation, tab.source]);

  // Tell the app where the reader is, once they pause, so it can be saved.
  useEffect(() => {
    const content = contentRef.current;
    if (!content || !onPositionChange) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const report = () => {
      timer = null;
      const position = readPosition(content);
      if (position) onPositionChange(tab.path, position);
    };
    const onScroll = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(report, POSITION_REPORT_MS);
    };
    content.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      content.removeEventListener("scroll", onScroll);
      if (timer) clearTimeout(timer);
    };
  }, [onPositionChange, tab.path, tab.kind]);

  const handleStart = useCallback(
    () => onEditStart(tab.path),
    [onEditStart, tab.path]
  );
  const handleEnd = useCallback(
    () => onEditEnd(tab.path),
    [onEditEnd, tab.path]
  );

  const handleCellCommit = useCallback(
    (cellOffset: number, newValue: string) => {
      const next = applyCellEdit(tab.source, cellOffset, newValue);
      if (next == null || next === tab.source) return;
      onSourceCommit(tab.path, tab.source, next);
    },
    [tab.path, tab.source, onSourceCommit]
  );

  const handleBlockCommit = useCallback(
    (startOffset: number, endOffset: number, newSource: string) => {
      const next = applyBlockEdit(
        tab.source,
        startOffset,
        endOffset,
        newSource
      );
      if (next === tab.source) return;
      onSourceCommit(tab.path, tab.source, next);
    },
    [tab.path, tab.source, onSourceCommit]
  );

  const doc = useMemo<DocContextValue>(
    () => ({
      path: tab.path,
      source: tab.source,
      revision: tab.revision,
      onCellCommit: handleCellCommit,
      onBlockCommit: handleBlockCommit,
      onEditStart: handleStart,
      onEditEnd: handleEnd,
      onOpenFile,
      onOpenUrl,
    }),
    [
      tab.path,
      tab.source,
      tab.revision,
      handleCellCommit,
      handleBlockCommit,
      handleStart,
      handleEnd,
      onOpenFile,
      onOpenUrl,
    ]
  );

  const handleTable = useCallback(
    (tableKey: string, change: Partial<TableView>) =>
      onTableChange(tab.path, tableKey, change),
    [onTableChange, tab.path]
  );
  const tables = useMemo<TablesContextValue>(
    () => ({ tables: tab.tables, onTableChange: handleTable }),
    [tab.tables, handleTable]
  );

  // Parsing and rendering the document is the expensive part; redo it only
  // when the text itself changes, not on tab switches, column drags, or
  // unrelated app state.
  const rendered = useMemo(
    () =>
      isMarkdown ? (
        <ReactMarkdown
          remarkPlugins={REMARK_PLUGINS}
          rehypePlugins={REHYPE_PLUGINS}
          urlTransform={(url, key, node) => {
            if (node.tagName === "img" && key === "src") return url;
            if (node.tagName === "a" && key === "href") {
              return resolveDocumentLink(url, tab.path)?.href ?? "";
            }
            return defaultUrlTransform(url);
          }}
          components={MARKDOWN_COMPONENTS}
        >
          {tab.source}
        </ReactMarkdown>
      ) : null,
    [isMarkdown, tab.path, tab.source]
  );

  // Non-markdown files render read-only as images, highlighted/raw text,
  // or a binary placeholder. None of the markdown editing
  // pipeline applies.
  if (tab.kind !== "markdown") {
    return (
      <div
        className="content"
        ref={contentRef}
        style={{ display: isActive ? "block" : "none" }}
        data-path={tab.path}
      >
        <div className="content-inner">
          {tab.kind === "image" ? (
            <ImageView path={tab.path} revision={tab.revision} />
          ) : (
            <CodeView kind={tab.kind} source={tab.source} path={tab.path} />
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="content"
      ref={contentRef}
      style={{ display: isActive ? "block" : "none" }}
      data-path={tab.path}
    >
      <div className="content-inner markdown-body">
        {fm && (
          <Properties
            fm={fm}
            onOpenUrl={(url) => {
              const target = resolveDocumentLink(url, tab.path);
              if (target?.kind === "local") {
                onOpenFile(target.path, target.hash);
              } else if (target?.kind === "external") {
                onOpenUrl(target.href);
              }
            }}
          />
        )}
        <DocContext.Provider value={doc}>
          <TablesContext.Provider value={tables}>
            {rendered}
          </TablesContext.Provider>
        </DocContext.Provider>
      </div>
    </div>
  );
});

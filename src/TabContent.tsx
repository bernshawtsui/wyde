import { useCallback, useEffect, useMemo, useRef } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import { CodeView } from "./CodeView";
import { DocumentLink } from "./DocumentLink";
import { EditableBlock } from "./EditableBlock";
import { EditableCell } from "./EditableCell";
import { DocumentImage, ImageView } from "./ImageView";
import { MermaidBlock } from "./MermaidBlock";
import { Properties } from "./Properties";
import { ResizableTable } from "./ResizableTable";
import { extractFrontmatter } from "./frontmatter";
import { scrollToDocumentHash } from "./lib/documentAnchors";
import { resolveDocumentLink } from "./lib/documentLink";
import type { TabKind } from "./lib/fileType";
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
  /** A fresh id allows repeated clicks on the same section to scroll again. */
  navigation?: { hash: string; id: number };
  /**
   * Column widths keyed by each table's `position.start.offset` in the
   * current source. Stable across in-table edits; resets to defaults if
   * a block edit shifts a table's offset.
   */
  widthsByTableOffset: Record<number, number[]>;
}

interface TabContentProps {
  tab: Tab;
  isActive: boolean;
  onSourceCommit: (path: string, next: string) => void;
  onWidthsChange: (path: string, tableOffset: number, widths: number[]) => void;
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
export function TabContent({
  tab,
  isActive,
  onSourceCommit,
  onWidthsChange,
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

  useEffect(() => {
    const navigation = tab.navigation;
    if (
      !isActive ||
      !isMarkdown ||
      !navigation ||
      !contentRef.current ||
      handledNavigationRef.current === navigation.id
    ) {
      return;
    }
    handledNavigationRef.current = navigation.id;
    scrollToDocumentHash(contentRef.current, navigation.hash);
  }, [isActive, isMarkdown, tab.navigation, tab.source]);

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
      onSourceCommit(tab.path, next);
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
      onSourceCommit(tab.path, next);
    },
    [tab.path, tab.source, onSourceCommit]
  );

  // Non-markdown files render read-only as images, highlighted/raw text,
  // or a binary placeholder. None of the markdown editing
  // pipeline below applies, so return before it.
  if (tab.kind !== "markdown") {
    return (
      <div
        className="content"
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
      <div className="content-inner">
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
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkFrontmatter]}
          rehypePlugins={[rehypeRaw, [rehypeSanitize, htmlSchema]]}
          urlTransform={(url, key, node) => {
            if (node.tagName === "img" && key === "src") return url;
            if (node.tagName === "a" && key === "href") {
              return resolveDocumentLink(url, tab.path)?.href ?? "";
            }
            return defaultUrlTransform(url);
          }}
          components={{
            img: ({ src, alt, title, width, height }) => (
              <DocumentImage
                documentPath={tab.path}
                src={src}
                alt={alt}
                title={title}
                width={width}
                height={height}
                revision={tab.revision}
              />
            ),
            a: ({ node: _node, ...rest }) => (
              <DocumentLink
                {...rest}
                documentPath={tab.path}
                onOpenFile={onOpenFile}
                onOpenUrl={onOpenUrl}
              />
            ),
            code: ({ className, children, ...rest }) => {
              // react-markdown gives fenced code blocks a `language-X`
              // class; inline code has no such class. Route mermaid to
              // its own renderer; everything else falls through.
              const langMatch = /language-(\w+)/.exec(className ?? "");
              if (langMatch?.[1] === "mermaid") {
                return (
                  <MermaidBlock
                    source={String(children).replace(/\n$/, "")}
                  />
                );
              }
              return (
                <code className={className} {...rest}>
                  {children}
                </code>
              );
            },
            table: ({ node, children }) => {
              const offset = node?.position?.start.offset ?? 0;
              return (
                <div className="table-wrap">
                  <ResizableTable
                    widths={tab.widthsByTableOffset[offset]}
                    onWidthsChange={(w) => onWidthsChange(tab.path, offset, w)}
                  >
                    {children}
                  </ResizableTable>
                </div>
              );
            },
            td: (props) => (
              <EditableCell
                {...props}
                source={tab.source}
                onCommit={handleCellCommit}
                onEditStart={handleStart}
                onEditEnd={handleEnd}
              />
            ),
            p: ({ node, children, id }) => (
              <EditableBlock
                as="p"
                id={id}
                node={node}
                source={tab.source}
                onCommit={handleBlockCommit}
                onEditStart={handleStart}
                onEditEnd={handleEnd}
              >
                {children}
              </EditableBlock>
            ),
            li: ({ node, children, id }) => (
              <EditableBlock
                as="li"
                id={id}
                node={node}
                source={tab.source}
                onCommit={handleBlockCommit}
                onEditStart={handleStart}
                onEditEnd={handleEnd}
              >
                {children}
              </EditableBlock>
            ),
            h1: ({ node, children, id }) => (
              <EditableBlock
                as="h1"
                id={id}
                multiline={false}
                node={node}
                source={tab.source}
                onCommit={handleBlockCommit}
                onEditStart={handleStart}
                onEditEnd={handleEnd}
              >
                {children}
              </EditableBlock>
            ),
            h2: ({ node, children, id }) => (
              <EditableBlock
                as="h2"
                id={id}
                multiline={false}
                node={node}
                source={tab.source}
                onCommit={handleBlockCommit}
                onEditStart={handleStart}
                onEditEnd={handleEnd}
              >
                {children}
              </EditableBlock>
            ),
            h3: ({ node, children, id }) => (
              <EditableBlock
                as="h3"
                id={id}
                multiline={false}
                node={node}
                source={tab.source}
                onCommit={handleBlockCommit}
                onEditStart={handleStart}
                onEditEnd={handleEnd}
              >
                {children}
              </EditableBlock>
            ),
            h4: ({ node, children, id }) => (
              <EditableBlock
                as="h4"
                id={id}
                multiline={false}
                node={node}
                source={tab.source}
                onCommit={handleBlockCommit}
                onEditStart={handleStart}
                onEditEnd={handleEnd}
              >
                {children}
              </EditableBlock>
            ),
            h5: ({ node, children, id }) => (
              <EditableBlock
                as="h5"
                id={id}
                multiline={false}
                node={node}
                source={tab.source}
                onCommit={handleBlockCommit}
                onEditStart={handleStart}
                onEditEnd={handleEnd}
              >
                {children}
              </EditableBlock>
            ),
            h6: ({ node, children, id }) => (
              <EditableBlock
                as="h6"
                id={id}
                multiline={false}
                node={node}
                source={tab.source}
                onCommit={handleBlockCommit}
                onEditStart={handleStart}
                onEditEnd={handleEnd}
              >
                {children}
              </EditableBlock>
            ),
          }}
        >
          {tab.source}
        </ReactMarkdown>
      </div>
    </div>
  );
}

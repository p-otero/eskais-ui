import type { SyntaxNode } from "@lezer/common"
import { Fragment, type ReactNode } from "react"

import { CodeBlock, type CodeBlockLabels } from "@/components/ui/code-block"
import { Link } from "@/components/ui/link"
import type { Frontmatter } from "@/components/ui/markdown-frontmatter"
import { renderSoleEmbed, wikilink, wikilinkParts } from "@/components/ui/markdown-view-links"
import type { WikilinkResolver } from "@/components/ui/markdown-syntax"
import {
  decodeEntity,
  linkTarget,
  normalizeLabel,
  plainLabel,
  safeHref,
  sizeInAlt,
  unescape,
  type ImageSize,
} from "@/components/ui/markdown-view-text"
import { FrontmatterDisplay } from "@/components/ui/markdown-view-links"

export const WikilinkDisplay = { link: "link", text: "text" } as const
export type WikilinkDisplay = (typeof WikilinkDisplay)[keyof typeof WikilinkDisplay]

type RenderOptions = {
  resolveWikilink?: WikilinkResolver
  wikilinkHref?: (slug: string) => string | undefined
  onWikilinkClick?: (target: string, event: Event | undefined) => void
  renderEmbed?: (target: string, alias: string | undefined) => ReactNode
  imageSize?: (src: string, alt: string) => ImageSize | undefined
  frontmatter?: FrontmatterDisplay
  renderFrontmatter?: (frontmatter: Frontmatter) => ReactNode
  frontmatterLabel?: string
  taskLabel: string
  /** Names for fenced code blocks and their copy buttons. */
  codeLabels?: Partial<CodeBlockLabels>
  /** Puts each table cell's offset in the source on `data-source-from`. */
  sourcePositions?: boolean
  renderLink?: (link: MarkdownLink) => ReactNode
  renderImage?: (image: MarkdownImage) => ReactNode
  /** `"text"` shows `[[wikilinks]]` and `![[embeds]]` as the text they were written as. */
  wikilinks?: WikilinkDisplay
  /** The text only grows at its end: blocks keep their place as their key, and list items are never tight. */
  appendOnly?: boolean
}

/** A link as written: its destination unescaped but not checked, its label rendered and as plain text. */
type MarkdownLink = { href: string; title?: string; children: ReactNode; text: string }
type MarkdownImage = { src: string; alt: string; title?: string }

type Context = RenderOptions & {
  src: string
  refs: Map<string, { href: string; title?: string }>
  /** Each heading's slug, by its start: the same ones `extractHeadings` gives. */
  slugs?: Map<number, string>
}

const slice = (cx: Context, node: { from: number; to: number }) => cx.src.slice(node.from, node.to)
const children = (node: SyntaxNode) => {
  const list: SyntaxNode[] = []
  for (let child = node.firstChild; child; child = child.nextSibling) list.push(child)
  return list
}

function inline(cx: Context, node: SyntaxNode, from = node.from, to = node.to, skip = new Set<string>()): ReactNode[] {
  const out: ReactNode[] = []
  let pos = from
  for (const child of children(node)) {
    if (child.to <= from || child.from >= to) continue
    if (child.from > pos) out.push(cx.src.slice(pos, child.from))
    if (!skip.has(child.name) && child.name !== "QuoteMark") out.push(renderInline(cx, child))
    pos = child.to
  }
  if (pos < to) out.push(cx.src.slice(pos, to))
  return out
}

function linkParts(cx: Context, node: SyntaxNode) {
  const marks = node.getChildren("LinkMark")
  const labelFrom = marks[0]?.to ?? node.from
  const labelTo = marks[1]?.from ?? node.to
  const url = node.getChild("URL")
  const title = node.getChild("LinkTitle")
  if (url)
    return {
      labelFrom,
      labelTo,
      raw: linkTarget(slice(cx, url)),
      href: safeHref(slice(cx, url)),
      title: title ? unescape(slice(cx, title).slice(1, -1)) : undefined,
      found: true,
    }
  const reference = node.getChild("LinkLabel")
  const key = normalizeLabel(
    reference && reference.to - reference.from > 2
      ? slice(cx, reference).slice(1, -1)
      : cx.src.slice(labelFrom, labelTo),
  )
  const ref = cx.refs.get(key)
  return {
    labelFrom,
    labelTo,
    raw: ref ? linkTarget(ref.href) : "",
    href: ref ? safeHref(ref.href) : undefined,
    title: ref?.title,
    found: Boolean(ref),
  }
}

function renderInline(cx: Context, node: SyntaxNode): ReactNode {
  const key = node.from
  switch (node.name) {
    case "Emphasis":
      return <em key={key}>{inline(cx, node, node.from, node.to, new Set(["EmphasisMark"]))}</em>
    case "StrongEmphasis":
      return <strong key={key}>{inline(cx, node, node.from, node.to, new Set(["EmphasisMark"]))}</strong>
    case "Strikethrough":
      return <del key={key}>{inline(cx, node, node.from, node.to, new Set(["StrikethroughMark"]))}</del>
    case "InlineCode": {
      const marks = node.getChildren("CodeMark")
      let text = cx.src.slice(marks[0]?.to ?? node.from, marks[1]?.from ?? node.to).replace(/\r?\n/g, " ")
      if (/^ .*[^ ].* $/s.test(text)) text = text.slice(1, -1)
      return <code key={key}>{text}</code>
    }
    case "Link":
    case "Image": {
      const parts = linkParts(cx, node)
      if (!parts.found) return slice(cx, node)
      const label = inline(
        cx,
        node,
        parts.labelFrom,
        parts.labelTo,
        new Set(["LinkMark", "URL", "LinkTitle", "LinkLabel"]),
      )
      if (node.name === "Image" && cx.renderImage) {
        const alt = sizeInAlt(cx.src.slice(parts.labelFrom, parts.labelTo)).alt
        return <Fragment key={key}>{cx.renderImage({ src: parts.raw, alt, title: parts.title })}</Fragment>
      }
      if (node.name === "Link" && cx.renderLink) {
        const text = plainLabel(cx.src.slice(parts.labelFrom, parts.labelTo))
        return (
          <Fragment key={key}>{cx.renderLink({ href: parts.raw, title: parts.title, children: label, text })}</Fragment>
        )
      }
      if (node.name === "Image") {
        // Perf: a width and height reserve the box before the image loads (CSS keeps `height: auto`), so nothing
        // below it shifts.
        const written = sizeInAlt(cx.src.slice(parts.labelFrom, parts.labelTo))
        const size = written.size ?? (parts.href ? cx.imageSize?.(parts.href, written.alt) : undefined)
        return (
          <img
            key={key}
            src={parts.href}
            alt={written.alt}
            title={parts.title}
            width={size?.width}
            height={size?.height}
            loading="lazy"
            decoding="async"
          />
        )
      }
      return parts.href === undefined ? (
        <span key={key}>{label}</span>
      ) : (
        <Link key={key} href={parts.href} title={parts.title}>
          {label}
        </Link>
      )
    }
    case "Autolink": {
      const url = node.getChild("URL")
      const text = url ? slice(cx, url) : slice(cx, node)
      const target = /^[^\s@:]+@/.test(text) ? `mailto:${text}` : text
      if (cx.renderLink) return <Fragment key={key}>{cx.renderLink({ href: target, children: text, text })}</Fragment>
      const href = safeHref(target)
      return href ? (
        <Link key={key} href={href}>
          {text}
        </Link>
      ) : (
        text
      )
    }
    case "Escape":
      return cx.src.slice(node.from + 1, node.to)
    case "Entity":
      return decodeEntity(slice(cx, node))
    case "HardBreak":
      return <br key={key} />
    case "Wikilink":
    case "Embed":
      if (cx.wikilinks === WikilinkDisplay.text) return slice(cx, node)
      return node.name === "Wikilink" ? renderWikilink(cx, node, key) : renderEmbed(cx, node, key)
    default:
      return slice(cx, node)
  }
}

function renderWikilink(cx: Context, node: SyntaxNode, key: number): ReactNode {
  const { slug, alias } = wikilinkParts(cx, node)
  return wikilink(cx, key, slug, alias, "markdown-wikilink")
}

function renderEmbed(cx: Context, node: SyntaxNode, key: number): ReactNode {
  const { slug, alias } = wikilinkParts(cx, node)
  if (!cx.renderEmbed) return wikilink(cx, key, slug, alias, "markdown-embed")
  return (
    <span key={key} data-slot="markdown-embed" data-target={slug}>
      {cx.renderEmbed(slug, alias)}
    </span>
  )
}

function isTight(cx: Context, list: SyntaxNode) {
  const items = children(list)
  return items.every((item, index) => {
    const next = items[index + 1]
    if (next && /\n[ \t]*\r?\n/.test(cx.src.slice(item.to, next.from))) return false
    const parts = children(item).filter((child) => child.name !== "ListMark")
    return parts.every((part, i) => !parts[i + 1] || !/\n[ \t]*\r?\n/.test(cx.src.slice(part.to, parts[i + 1]!.from)))
  })
}

function blocks(cx: Context, node: SyntaxNode, tight = false): ReactNode[] {
  return children(node).map((child) => renderBlock(cx, child, tight))
}

function renderBlock(cx: Context, node: SyntaxNode, tight = false): ReactNode {
  const key = node.from
  const heading = /^(ATX|Setext)Heading(\d)$/.exec(node.name)
  if (heading) {
    const Tag = (["h1", "h2", "h3", "h4", "h5", "h6"] as const)[Number(heading[2]) - 1] ?? "h6"
    const marks = node.getChildren("HeaderMark")
    const from = heading[1] === "ATX" ? (marks[0]?.to ?? node.from) : node.from
    const to = heading[1] === "ATX" ? (marks[1]?.from ?? node.to) : (marks[0]?.from ?? node.to)
    return (
      <Tag key={key} data-slug={cx.slugs?.get(node.from)}>
        {trim(inline(cx, node, from, to, new Set(["HeaderMark"])))}
      </Tag>
    )
  }
  switch (node.name) {
    case "Paragraph":
      return (
        renderSoleEmbed(cx, node) ??
        (tight ? <span key={key}>{trim(inline(cx, node))}</span> : <p key={key}>{trim(inline(cx, node))}</p>)
      )
    case "Blockquote":
      return <blockquote key={key}>{blocks(cx, node)}</blockquote>
    case "BulletList":
      return <ul key={key}>{blocks(cx, node, !cx.appendOnly && isTight(cx, node))}</ul>
    case "OrderedList": {
      const start = Number.parseInt(slice(cx, node.getChild("ListItem")?.getChild("ListMark") ?? node), 10)
      return (
        <ol key={key} start={start === 1 || Number.isNaN(start) ? undefined : start}>
          {blocks(cx, node, !cx.appendOnly && isTight(cx, node))}
        </ol>
      )
    }
    case "ListItem":
      return <li key={key}>{blocks(cx, node, tight)}</li>
    case "Task": {
      const marker = node.getChild("TaskMarker")
      const checked = marker ? /x/i.test(slice(cx, marker)) : false
      return (
        <span key={key} data-slot="markdown-view-task">
          <input type="checkbox" checked={checked} readOnly disabled aria-label={cx.taskLabel} />
          <span>{trim(inline(cx, node, marker?.to ?? node.from, node.to, new Set(["TaskMarker"])))}</span>
        </span>
      )
    }
    case "FencedCode": {
      const info = node.getChild("CodeInfo")
      const text = node.getChild("CodeText")
      return (
        <CodeBlock
          key={key}
          code={text ? slice(cx, text) : ""}
          language={info ? slice(cx, info) : undefined}
          labels={cx.codeLabels}
        />
      )
    }
    case "CodeBlock":
      return <CodeBlock key={key} code={slice(cx, node).replace(/^( {1,4}|\t)/gm, "")} labels={cx.codeLabels} />
    case "HorizontalRule":
      return <hr key={key} />
    case "Table":
      return renderTable(cx, node)
    case "LinkReference":
    case "ListMark":
    case "QuoteMark":
      return null
    default:
      return (
        <pre key={key} data-slot="markdown-view-raw">
          {slice(cx, node)}
        </pre>
      )
  }
}

function renderTable(cx: Context, node: SyntaxNode) {
  const header = node.getChild("TableHeader")
  const delimiter = node.getChild("TableDelimiter")
  const delimiterLine = delimiter ? slice(cx, delimiter) : ""
  const align = delimiterLine
    .replace(/^\s*\|/, "")
    .replace(/\|\s*$/, "")
    .split("|")
    .map((cell) => {
      const value = cell.trim()
      if (value.startsWith(":") && value.endsWith(":")) return "center" as const
      if (value.endsWith(":")) return "right" as const
      return value.startsWith(":") ? ("left" as const) : undefined
    })
  const columns = align.map((textAlign, column) => ({ textAlign, column }))
  const cells = (row: SyntaxNode, Tag: "th" | "td") => {
    const list = row.getChildren("TableCell")
    return columns.map(({ textAlign, column }) => {
      const cell = list[column]
      return (
        <Tag
          key={column}
          style={textAlign ? { textAlign } : undefined}
          data-source-from={cx.sourcePositions ? (cell?.from ?? row.from) : undefined}
        >
          {cell ? trim(inline(cx, cell)) : null}
        </Tag>
      )
    })
  }
  return (
    <table key={node.from}>
      {header && (
        <thead>
          <tr>{cells(header, "th")}</tr>
        </thead>
      )}
      <tbody>
        {node.getChildren("TableRow").map((row) => (
          <tr key={row.from}>{cells(row, "td")}</tr>
        ))}
      </tbody>
    </table>
  )
}

function trim(nodes: ReactNode[]) {
  const first = nodes[0]
  if (typeof first === "string") nodes[0] = first.trimStart()
  const last = nodes.at(-1)
  if (typeof last === "string") nodes[nodes.length - 1] = last.trimEnd()
  return nodes
}

export { children, FrontmatterDisplay, renderBlock, safeHref, slice }
export type { Context as RenderContext, MarkdownImage, MarkdownLink, RenderOptions }

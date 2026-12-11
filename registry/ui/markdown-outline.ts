import type { SyntaxNode, Tree } from "@lezer/common"

import { frontmatterBounds } from "@/components/ui/markdown-frontmatter"
import { markdownParser } from "@/components/ui/markdown-syntax"

type MarkdownHeading = {
  level: number
  /** The heading as plain text: marks dropped, a wikilink as its label. */
  text: string
  /**
   * Its anchor, unique in the document: the text lowercased, punctuation dropped, spaces as `-`, and `-1`, `-2`…
   * after a repeat. `MarkdownView` puts it on the rendered heading as `data-slug`.
   */
  slug: string
  /** The line it starts on, from 1, as the editor counts lines. */
  line: number
  /** Offsets in the Markdown: the heading's start and end, and where its text starts after the `#` marks. */
  from: number
  to: number
  textFrom: number
}

const MARKS = new Set([
  "HeaderMark",
  "EmphasisMark",
  "CodeMark",
  "LinkMark",
  "URL",
  "LinkTitle",
  "LinkLabel",
  "StrikethroughMark",
  "WikilinkMark",
  "WikilinkPipe",
  "EmbedMark",
])

function plainText(src: string, node: SyntaxNode, from = node.from, to = node.to): string {
  if (node.name === "Wikilink" || node.name === "Embed") {
    const label = node.getChild("WikilinkLabel") ?? node.getChild("WikilinkTarget")
    return label ? src.slice(label.from, label.to) : ""
  }
  if (node.name === "Escape") return src.slice(node.from + 1, node.to)
  let text = ""
  let pos = from
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.to <= from || child.from >= to) continue
    text += src.slice(pos, child.from)
    if (!MARKS.has(child.name)) text += plainText(src, child)
    pos = child.to
  }
  return text + src.slice(pos, to)
}

const HEADING_CONTAINERS = new Set(["Document", "Blockquote", "BulletList", "OrderedList", "ListItem"])

function slugify(text: string) {
  const slug = text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s/g, "-")
  return slug || "heading"
}

/** The counts a slugger changed, each with the value it had before, so they can be undone in reverse. */
type SlugJournal = [key: string, previous: number | undefined][]

// Spec: GitHub's anchors: a slug already taken gets `-1`, `-2`… after it, in document order.
function createSlugger(counts = new Map<string, number>(), journal?: SlugJournal) {
  const set = (key: string, value: number) => {
    journal?.push([key, counts.get(key)])
    counts.set(key, value)
  }
  return (base: string) => {
    let slug = base
    while (counts.has(slug)) {
      const count = (counts.get(base) ?? 0) + 1
      set(base, count)
      slug = `${base}-${String(count)}`
    }
    set(slug, 0)
    return slug
  }
}

function undoSlugs(counts: Map<string, number>, journal: SlugJournal) {
  for (let index = journal.length - 1; index >= 0; index--) {
    const [key, previous] = journal[index]!
    if (previous === undefined) counts.delete(key)
    else counts.set(key, previous)
  }
}

/** A heading before its slug, which depends on the headings before it, and its line. */
type FoundHeading = Omit<MarkdownHeading, "slug" | "line"> & { base: string }

/** The headings in `top` and the blocks it contains that start at `start` or after. */
function findHeadings(markdown: string, top: SyntaxNode, start = 0): FoundHeading[] {
  const found: FoundHeading[] = []
  top.cursor().iterate((ref) => {
    const match = /^(ATX|Setext)Heading(\d)$/.exec(ref.name)
    if (!match) return HEADING_CONTAINERS.has(ref.name) && ref.to > start ? undefined : false
    if (ref.from < start) return false
    const node = ref.node
    const marks = node.getChildren("HeaderMark")
    const atx = match[1] === "ATX"
    const textFrom = atx ? (marks[0]?.to ?? node.from) : node.from
    const textTo = atx ? (marks[1]?.from ?? node.to) : (marks[0]?.from ?? node.to)
    const contentStart = atx ? textFrom + (/^[ \t]*/.exec(markdown.slice(textFrom, textTo))?.[0].length ?? 0) : textFrom
    const text = plainText(markdown, node, textFrom, textTo).replace(/\s+/g, " ").trim()
    found.push({
      level: Number(match[2]),
      text,
      base: slugify(text),
      from: node.from,
      to: node.to,
      textFrom: contentStart,
    })
    return false
  })
  return found
}

/** Every heading of a Markdown document in order, frontmatter left out, for an outline or a table of contents. */
function extractHeadings(markdown: string): MarkdownHeading[] {
  return headingsOf(markdown, markdownParser.parse(markdown))
}

/** The headings of `markdown` from its parse tree, as `extractHeadings` gives them. */
function headingsOf(markdown: string, tree: Tree): MarkdownHeading[] {
  const slug = createSlugger()
  let line = 1
  let counted = 0
  const lineAt = (pos: number) => {
    for (
      let index = markdown.indexOf("\n", counted);
      index >= 0 && index < pos;
      index = markdown.indexOf("\n", index + 1)
    ) {
      line++
      counted = index + 1
    }
    if (counted < pos) counted = pos
    return line
  }
  return findHeadings(markdown, tree.topNode, frontmatterBounds(markdown)?.to ?? 0).map(({ base, ...heading }) => ({
    ...heading,
    slug: slug(base),
    line: lineAt(heading.from),
  }))
}

export { createSlugger, extractHeadings, findHeadings, headingsOf, undoSlugs }
export type { FoundHeading, MarkdownHeading, SlugJournal }

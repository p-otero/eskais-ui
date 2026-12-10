import { TreeFragment, type SyntaxNode, type Tree } from "@lezer/common"
import type { ReactNode } from "react"

import { parseFrontmatter } from "@/components/ui/markdown-frontmatter"
import { createSlugger, findHeadings, type FoundHeading } from "@/components/ui/markdown-outline"
import { markdownParser } from "@/components/ui/markdown-syntax"
import { renderFrontmatter } from "@/components/ui/markdown-view-links"
import {
  children,
  renderBlock,
  slice,
  type RenderContext as Context,
  type RenderOptions,
} from "@/components/ui/markdown-view-render"
import { commonPrefix, hash, normalizeLabel, unescape } from "@/components/ui/markdown-view-text"

// Perf: a reference definition is a block, so only block containers are walked, not every inline node.
const REFERENCE_CONTAINERS = new Set(["Document", "Blockquote", "BulletList", "OrderedList", "ListItem"])

type Reference = { href: string; title?: string }

function referencesIn(cx: Context, top: SyntaxNode) {
  const found: [string, Reference][] = []
  top.cursor().iterate((ref) => {
    if (ref.name !== "LinkReference") return REFERENCE_CONTAINERS.has(ref.name) ? undefined : false
    const node = ref.node
    const label = node.getChild("LinkLabel")
    const url = node.getChild("URL")
    const title = node.getChild("LinkTitle")
    if (!label || !url) return false
    found.push([
      normalizeLabel(slice(cx, label).slice(1, -1)),
      { href: slice(cx, url), title: title ? unescape(slice(cx, title).slice(1, -1)) : undefined },
    ])
    return false
  })
  return found
}

type MarkdownBlock = {
  key: string
  text: string
  /** The slugs of the headings in the block, which a repeated heading elsewhere can change. */
  anchors: string
  render: () => ReactNode
}

type Parsed = { src: string; tree: Tree; blocks: readonly BlockSource[] }

// Perf: a top-level block's place, text, digest, headings and reference definitions, kept so an unchanged block isn't
// read again.
type BlockSource = {
  from: number
  to: number
  text: string
  digest: string
  headings: readonly FoundHeading[]
  references: readonly (readonly [string, Reference])[]
}

// Perf: reuses the previous parse for everything outside the one edited range.
function parse(src: string, previous: Parsed | undefined, start: number) {
  if (!previous) return markdownParser.parse(src)
  const old = previous.src
  const max = Math.min(old.length, src.length)
  let end = 0
  while (end < max - start && old.charCodeAt(old.length - 1 - end) === src.charCodeAt(src.length - 1 - end)) end++
  const change = { fromA: start, toA: old.length - end, fromB: start, toB: src.length - end }
  const fragments = TreeFragment.applyChanges(TreeFragment.addTree(previous.tree), [change])
  return markdownParser.parse(src, fragments)
}

function markdownBlocks(src: string, options: RenderOptions, previous?: Parsed) {
  const unchangedUntil = previous ? commonPrefix(previous.src, src) : 0
  const tree = previous?.src === src ? previous.tree : parse(src, previous, unchangedUntil)
  // Spec: CommonMark parses leading YAML as a rule and a setext heading; frontmatter renders as one block.
  const frontmatter = parseFrontmatter(src)
  const start = frontmatter?.to ?? 0
  const slugs = new Map<number, string>()
  const cx: Context = { ...options, src, refs: new Map(), slugs }
  const seen = new Map<string, number>()
  const block = (text: string, render: () => ReactNode, anchors = "", known?: string): MarkdownBlock => {
    const digest = known ?? hash(text)
    const count = seen.get(digest) ?? 0
    seen.set(digest, count + 1)
    return { key: `${digest}.${String(count)}`, text, anchors, render }
  }
  // Perf: blocks wholly before the first changed character keep their text, digest, headings and references, so a
  // streamed reply costs the block it grows and a walk over the others, not a copy, a hash and a parse-tree walk of the
  // whole text per token.
  const earlier = previous?.blocks ?? []
  const sources: BlockSource[] = []
  const sourceOf = (node: SyntaxNode, index: number): BlockSource => {
    const before = earlier[index]
    const source =
      before && before.from === node.from && before.to === node.to && node.to <= unchangedUntil
        ? before
        : {
            from: node.from,
            to: node.to,
            text: slice(cx, node),
            digest: "",
            headings: findHeadings(src, node, start),
            references: referencesIn(cx, node),
          }
    if (source.digest === "") source.digest = hash(source.text)
    sources.push(source)
    return source
  }
  const nodes = children(tree.topNode).filter((node) => !frontmatter || node.to > frontmatter.to)
  const slug = createSlugger()
  const list: MarkdownBlock[] = nodes.map((node, index) => {
    const source = sourceOf(node, index)
    for (const [key, reference] of source.references) if (!cx.refs.has(key)) cx.refs.set(key, reference)
    const anchors = source.headings.map((heading) => {
      const unique = slug(heading.base)
      slugs.set(heading.from, unique)
      return unique
    })
    return block(source.text, () => renderBlock(cx, node), anchors.join(" "), source.digest)
  })
  if (frontmatter && (cx.renderFrontmatter || (cx.frontmatter ?? "hide") !== "hide")) {
    const source = `${cx.frontmatter ?? "custom"}\n${src.slice(frontmatter.from, frontmatter.to)}`
    list.unshift(block(source, () => renderFrontmatter(cx, frontmatter)))
  }
  if (options.appendOnly) list.forEach((each, index) => (each.key = `b${String(index)}`))
  const references = hash(JSON.stringify([...cx.refs]))
  return { blocks: list, references, parsed: { src, tree, blocks: sources } satisfies Parsed }
}

function renderMarkdown(src: string, options: RenderOptions): ReactNode[] {
  return markdownBlocks(src, options).blocks.map((block) => block.render())
}

export { markdownBlocks, renderMarkdown }
export type { MarkdownBlock, Parsed }

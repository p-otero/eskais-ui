import { TreeFragment, type SyntaxNode, type Tree } from "@lezer/common"
import type { ReactNode } from "react"

import { parseFrontmatter } from "@/components/ui/markdown-frontmatter"
import { headingsOf } from "@/components/ui/markdown-outline"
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

function collectReferences(cx: Context, top: SyntaxNode) {
  top.cursor().iterate((ref) => {
    if (ref.name !== "LinkReference") return REFERENCE_CONTAINERS.has(ref.name) ? undefined : false
    const node = ref.node
    const label = node.getChild("LinkLabel")
    const url = node.getChild("URL")
    const title = node.getChild("LinkTitle")
    if (!label || !url) return false
    const key = normalizeLabel(slice(cx, label).slice(1, -1))
    if (!cx.refs.has(key))
      cx.refs.set(key, { href: slice(cx, url), title: title ? unescape(slice(cx, title).slice(1, -1)) : undefined })
    return false
  })
}

type MarkdownBlock = {
  key: string
  text: string
  /** The slugs of the headings in the block, which a repeated heading elsewhere can change. */
  anchors: string
  render: () => ReactNode
}

type Parsed = { src: string; tree: Tree; blocks: readonly BlockSource[] }

// Perf: a top-level block's place, text and digest, kept so an unchanged block isn't read again.
type BlockSource = { from: number; to: number; text: string; digest: string }

// Perf: reuses the previous parse for everything outside the one edited range.
function parse(src: string, previous?: Parsed) {
  if (!previous) return markdownParser.parse(src)
  const old = previous.src
  const max = Math.min(old.length, src.length)
  const start = commonPrefix(old, src)
  let end = 0
  while (end < max - start && old.charCodeAt(old.length - 1 - end) === src.charCodeAt(src.length - 1 - end)) end++
  const change = { fromA: start, toA: old.length - end, fromB: start, toB: src.length - end }
  const fragments = TreeFragment.applyChanges(TreeFragment.addTree(previous.tree), [change])
  return markdownParser.parse(src, fragments)
}

function markdownBlocks(src: string, options: RenderOptions, previous?: Parsed) {
  const tree = previous?.src === src ? previous.tree : parse(src, previous)
  const headings = headingsOf(src, tree)
  const cx: Context = {
    ...options,
    src,
    refs: new Map(),
    slugs: new Map(headings.map((heading) => [heading.from, heading.slug])),
  }
  collectReferences(cx, tree.topNode)
  const seen = new Map<string, number>()
  const block = (text: string, render: () => ReactNode, anchors = "", known?: string): MarkdownBlock => {
    const digest = known ?? hash(text)
    const count = seen.get(digest) ?? 0
    seen.set(digest, count + 1)
    return { key: `${digest}.${String(count)}`, text, anchors, render }
  }
  // Perf: blocks wholly before the first changed character keep their text and digest, so a streamed reply costs the
  // block it grows and a walk over the others, not a copy and a hash of the whole text per token.
  const unchangedUntil = previous ? commonPrefix(previous.src, src) : 0
  const earlier = previous?.blocks ?? []
  const sources: BlockSource[] = []
  const sourceOf = (node: SyntaxNode, index: number): BlockSource => {
    const before = earlier[index]
    const source =
      before && before.from === node.from && before.to === node.to && node.to <= unchangedUntil
        ? before
        : { from: node.from, to: node.to, text: slice(cx, node), digest: "" }
    if (source.digest === "") source.digest = hash(source.text)
    sources.push(source)
    return source
  }
  let next = 0
  const anchorsIn = (node: SyntaxNode) => {
    const slugs: string[] = []
    while (next < headings.length && headings[next]!.from < node.from) next++
    for (; next < headings.length && headings[next]!.from < node.to; next++) slugs.push(headings[next]!.slug)
    return slugs.join(" ")
  }
  // Spec: CommonMark parses leading YAML as a rule and a setext heading; frontmatter renders as one block.
  const frontmatter = parseFrontmatter(src)
  const nodes = children(tree.topNode).filter((node) => !frontmatter || node.to > frontmatter.to)
  const list: MarkdownBlock[] = nodes.map((node, index) => {
    const source = sourceOf(node, index)
    return block(source.text, () => renderBlock(cx, node), anchorsIn(node), source.digest)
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

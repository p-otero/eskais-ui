import { NodeType, Tree, TreeFragment, type SyntaxNode } from "@lezer/common"
import type { ReactNode } from "react"

import { parseFrontmatter } from "@/components/ui/markdown-frontmatter"
import {
  createSlugger,
  findHeadings,
  undoSlugs,
  type FoundHeading,
  type SlugJournal,
} from "@/components/ui/markdown-outline"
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

type Parsed = { src: string; tree: Tree; blocks: readonly BlockSource[]; append?: AppendState }

// Perf: what an append-only text keeps between parses: the blocks before its last two, which nothing appended can
// change, with their places and what each added to the shared slugs and references, so the next parse starts at the
// last two blocks and leaves the others as they are.
type AppendState = {
  options: RenderOptions
  cx: Context
  slugCounts: Map<string, number>
  blocks: MarkdownBlock[]
  places: { from: number; to: number }[]
  journals: { slugs: SlugJournal; references: string[] }[]
  references: string
}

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

const lineStart = (src: string, pos: number) => src.lastIndexOf("\n", pos - 1) + 1

function topBlocksFrom(src: string, from: number) {
  const tail = markdownParser.parse(src.slice(from))
  const document = new Tree(NodeType.none, [tail], [from], src.length).topNode.firstChild
  return document ? children(document) : []
}

function rewind(state: AppendState, to: number) {
  let referencesChanged = false
  for (let index = state.journals.length - 1; index >= to; index--) {
    const journal = state.journals[index]!
    undoSlugs(state.slugCounts, journal.slugs)
    for (const key of journal.references) state.cx.refs.delete(key)
    referencesChanged ||= journal.references.length > 0
  }
  state.blocks.length = to
  state.places.length = to
  state.journals.length = to
  return referencesChanged
}

function freshAppendState(options: RenderOptions, src: string): AppendState {
  return {
    options,
    cx: { ...options, src, refs: new Map(), slugs: new Map() },
    slugCounts: new Map(),
    blocks: [],
    places: [],
    journals: [],
    references: hash("[]"),
  }
}

// Perf: a block can only change while it is one of the last two: appended text can turn a paragraph into a heading
// or a table, join a list, or give a reference definition its title, but never reaches past a block that follows.
// So a parse starts at the line of the second-to-last block that begins before the first changed character, and the
// blocks before it keep their elements, their slugs and their references.
function appendBlocks(src: string, options: RenderOptions, previous: Parsed | undefined) {
  const before = previous?.append?.options === options ? previous.append : undefined
  const state = before ?? freshAppendState(options, src)
  const unchangedUntil = before && previous ? commonPrefix(previous.src, src) : 0
  let starting = 0
  while (starting < state.places.length && state.places[starting]!.from < unchangedUntil) starting++
  const keep = Math.max(0, starting - 2)
  const restartAt = keep > 0 ? state.places[keep]!.from : 0
  const { cx } = state
  cx.src = src
  let referencesChanged = rewind(state, keep)
  let nodes = topBlocksFrom(src, lineStart(src, restartAt))
  if (keep > 0 && nodes[0]?.from !== restartAt) {
    referencesChanged = rewind(state, 0) || referencesChanged
    nodes = topBlocksFrom(src, 0)
  }
  for (const node of nodes) {
    const slugs: SlugJournal = []
    const journal = { slugs, references: new Array<string>() }
    for (const [key, reference] of referencesIn(cx, node)) {
      if (cx.refs.has(key)) continue
      cx.refs.set(key, reference)
      journal.references.push(key)
      referencesChanged = true
    }
    const slug = createSlugger(state.slugCounts, slugs)
    const anchors = findHeadings(src, node).map((heading) => {
      const unique = slug(heading.base)
      cx.slugs?.set(heading.from, unique)
      return unique
    })
    state.blocks.push({
      key: `b${String(state.blocks.length)}`,
      text: slice(cx, node),
      anchors: anchors.join(" "),
      render: () => renderBlock(cx, node),
    })
    state.places.push({ from: node.from, to: node.to })
    state.journals.push(journal)
  }
  if (referencesChanged) state.references = hash(JSON.stringify([...cx.refs]))
  return {
    blocks: state.blocks.slice(),
    references: state.references,
    parsed: { src, tree: Tree.empty, blocks: [], append: state } satisfies Parsed,
  }
}

function markdownBlocks(src: string, options: RenderOptions, previous?: Parsed) {
  if (options.appendOnly && !parseFrontmatter(src)) return appendBlocks(src, options, previous)
  if (previous?.append) previous = undefined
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

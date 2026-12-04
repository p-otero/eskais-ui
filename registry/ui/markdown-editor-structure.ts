import { ensureSyntaxTree, syntaxTree } from "@codemirror/language"
import { EditorSelection, EditorState, type Line, type Text, type Transaction } from "@codemirror/state"
import type { SyntaxNode, Tree } from "@lezer/common"

import { frontmatterBounds } from "@/components/ui/markdown-frontmatter"

type Span = { from: number; to: number }

/** The block syntax at the start of a line, which the preview never shows as text. */
type LineStructure = {
  /** Ranges hidden outright: indentation, `>` marks and a heading's `#`s. */
  hidden: Span[]
  /** End of the hidden run that starts the line; the caret never rests inside it. */
  hiddenEnd: number
  /** Where the line's text starts, after every marker. */
  contentStart: number
  depth: number
  quote: number
  heading?: number
  bullet?: Span
  ordered?: Span
  task?: Span & { checked: boolean }
  listItem?: SyntaxNode
  continuation?: boolean
}

const frontmatterEnds = new WeakMap<Text, number>()
const FRONTMATTER_SCAN = 65_536

/**
 * Where the leading YAML block ends (its closing fence), or -1. It parses as a rule and a setext heading, so the
 * preview leaves that range as written and the caret moves through it freely.
 */
function frontmatterEnd(state: EditorState) {
  const { doc } = state
  let end = frontmatterEnds.get(doc)
  if (end === undefined) {
    const opens = /^\uFEFF?---[ \t]*$/.test(doc.line(1).text)
    end = opens ? (frontmatterBounds(doc.sliceString(0, FRONTMATTER_SCAN))?.to ?? -1) : -1
    frontmatterEnds.set(doc, end)
  }
  return end
}

const MARKS = new Set(["QuoteMark", "ListMark", "TaskMarker", "HeaderMark"])
const isSpace = (char: string | undefined) => char === " " || char === "\t"

function listDepth(node: SyntaxNode | null) {
  let depth = 0
  for (let at = node; at; at = at.parent) if (at.name === "ListItem") depth++
  return depth
}

const BLOCK_MARK_HOLDERS =
  /^(Document|Blockquote|BulletList|OrderedList|ListItem|Task|Paragraph|FencedCode|ATXHeading\d)$/

/**
 * The syntax tree, parsed at least through `pos`. CodeMirror parses each new state for a fixed time and leaves the rest
 * to an idle callback, so on a busy machine the tree can stop short of the line the caret or a command reads.
 */
function parsedThrough(state: EditorState, pos: number) {
  const tree = syntaxTree(state)
  return tree.length >= pos ? tree : (ensureSyntaxTree(state, pos, Infinity) ?? tree)
}

/** Every block mark that starts between `from` and `to`, by position, in one walk of the tree. */
function blockMarks(tree: Tree, from: number, to: number) {
  const marks = new Map<number, SyntaxNode>()
  tree.iterate({
    from,
    to,
    enter(ref) {
      if (MARKS.has(ref.name)) {
        if (ref.from >= from) marks.set(ref.from, ref.node)
        return false
      }
      return BLOCK_MARK_HOLDERS.test(ref.name) ? undefined : false
    },
  })
  return marks
}

function lineStructure(
  state: EditorState,
  line: Line,
  tree = parsedThrough(state, line.to),
  marks = blockMarks(tree, line.from, line.to),
): LineStructure {
  const result: LineStructure = { hidden: [], hiddenEnd: line.from, contentStart: line.from, depth: 0, quote: 0 }
  const text = line.text
  const charAt = (pos: number) => text[pos - line.from]
  const spacesFrom = (pos: number) => {
    while (pos < line.to && isSpace(charAt(pos))) pos++
    return pos
  }
  let pos = line.from
  let hiddenEnd: number | undefined
  for (;;) {
    const start = spacesFrom(pos)
    const mark = marks.get(start)
    if (!mark) break
    if (mark.name === "QuoteMark") {
      const end = isSpace(charAt(mark.to)) ? mark.to + 1 : mark.to
      result.hidden.push({ from: pos, to: end })
      result.quote++
      pos = end
    } else if (mark.name === "ListMark") {
      const end = Math.min(spacesFrom(mark.to), mark.to + 4)
      if (start > pos) result.hidden.push({ from: pos, to: start })
      result.listItem = mark.parent ?? undefined
      result.depth = listDepth(mark)
      if (mark.parent?.parent?.name === "OrderedList") {
        result.ordered = { from: mark.from, to: mark.to }
        hiddenEnd ??= start
      } else {
        result.bullet = { from: mark.from, to: end }
      }
      pos = end
    } else if (mark.name === "TaskMarker") {
      const checked = /x/i.test(state.sliceDoc(mark.from + 1, mark.to - 1))
      result.task = { from: mark.from, to: mark.to, checked }
      pos = isSpace(charAt(mark.to)) ? mark.to + 1 : mark.to
      if (pos > mark.to) result.hidden.push({ from: mark.to, to: pos })
    } else if (mark.name === "HeaderMark" && mark.parent?.name.startsWith("ATX") && !mark.prevSibling) {
      const end = spacesFrom(mark.to)
      result.hidden.push({ from: pos, to: end })
      result.heading = Number(mark.parent.name.slice(-1))
      pos = end
      break
    } else {
      break
    }
  }
  if (pos === line.from && isSpace(text[0])) {
    const start = spacesFrom(pos)
    const inner = tree.resolveInner(start, 1)
    const depth = listDepth(inner)
    if (depth > 0 && (inner.name === "Paragraph" || inner.name === "Task") && start < line.to) {
      result.hidden.push({ from: line.from, to: start })
      result.depth = depth
      result.continuation = true
      pos = start
    }
  }
  result.contentStart = pos
  result.hiddenEnd = hiddenEnd ?? pos
  return result
}

/**
 * Keeps an empty caret out of a line's hidden prefix, so typing lands in the text. Moving left from the text's
 * start goes on to the previous line instead of stopping at the hidden marks.
 */
const caretOutOfPrefix = EditorState.transactionFilter.of((transaction: Transaction) => {
  const selection = transaction.selection
  if (!selection || selection.ranges.length !== 1 || !selection.main.empty) return transaction
  const state = transaction.state
  const head = selection.main.head
  const line = state.doc.lineAt(head)
  if (head - line.from > 64 || head <= frontmatterEnd(state)) return transaction
  const structure = lineStructure(state, line)
  if (structure.hiddenEnd === line.from || head >= structure.hiddenEnd) return transaction
  const previous = transaction.startState.selection.main
  const movingBack = previous.empty && transaction.changes.mapPos(previous.head) === structure.hiddenEnd
  const target = movingBack && line.number > 1 ? line.from - 1 : structure.hiddenEnd
  return [transaction, { selection: EditorSelection.cursor(target), sequential: true }]
})

export { blockMarks, caretOutOfPrefix, frontmatterEnd, lineStructure, listDepth, parsedThrough }
export type { LineStructure, Span }

import { Align } from "@/lib/align"
const MATCH = "eskais-document-match"
const CURRENT = "eskais-document-match-current"

// Spec: a PDF's text layer is transparent over its canvas, so a match is a translucent fill that lets the drawn text
// show through, the same in a Word document.
/** The rules that paint search matches: in the page's stylesheet, and again in a shadow root's for its own text. */
const highlightCss = `::highlight(${MATCH}){background-color:color-mix(in oklab,var(--warning) 40%,transparent)}::highlight(${CURRENT}){background-color:color-mix(in oklab,var(--primary) 45%,transparent)}`

const owners = new Map<object, { all: readonly Range[]; current: readonly Range[] }>()

const supported = () => typeof CSS !== "undefined" && "highlights" in CSS && typeof Highlight === "function"

function repaint() {
  if (!supported()) return
  const all: Range[] = []
  const current: Range[] = []
  for (const ranges of owners.values()) {
    all.push(...ranges.all)
    current.push(...ranges.current)
  }
  CSS.highlights.set(MATCH, new Highlight(...all))
  CSS.highlights.set(CURRENT, new Highlight(...current))
}

/**
 * Paints one viewer's search matches with the CSS Custom Highlight API, without touching the document's DOM, so text
 * stays selectable and pdf.js's text layer and docx-preview's markup stay as they were. Viewers share the two
 * highlights; each replaces only its own ranges. Browsers without the API show the current match by scrolling to it.
 */
function paintMatches(owner: object, all: readonly Range[], current: readonly Range[]) {
  if (all.length === 0 && current.length === 0) owners.delete(owner)
  else owners.set(owner, { all, current })
  repaint()
}

/** A range over `text`'s characters from `start` to `end`, across the text nodes that hold them in order. */
function rangeOver(nodes: readonly { node: Text; start: number }[], start: number, end: number): Range | undefined {
  const at = (offset: number, edge: Exclude<Align, typeof Align.center>) => {
    let low = 0
    let high = nodes.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      const begins = nodes[middle]!.start
      if (begins < offset || (edge === Align.start && begins === offset)) low = middle
      else high = middle - 1
    }
    const entry = nodes[low]
    if (!entry) return undefined
    return { node: entry.node, offset: Math.min(entry.node.data.length, Math.max(0, offset - entry.start)) }
  }
  const from = at(start, "start")
  const to = at(end, "end")
  if (!from || !to) return undefined
  const range = from.node.ownerDocument.createRange()
  range.setStart(from.node, from.offset)
  range.setEnd(to.node, to.offset)
  return range
}

export { highlightCss, paintMatches, rangeOver }

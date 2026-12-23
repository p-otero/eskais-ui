import { renderToStaticMarkup } from "react-dom/server"

import { markdownBlocks, type Parsed } from "@/components/ui/markdown-view-blocks"

const appendOptions = { appendOnly: true, taskLabel: "Task done" }

// Perf: the view renders a block again only when its text, anchors or the link references change, so a block's HTML
// is kept under those three, one cache per side; rendering every code block on each of hundreds of steps took seconds.
const htmlCache = () => new Map<string, string>()

// Perf: `withHtml` false compares the blocks and references alone, for the steps between two whose HTML is compared.
const snapshot = (src: string, previous?: Parsed, cache = htmlCache(), withHtml = true) => {
  const result = markdownBlocks(src, previous ? appendOptions : { ...appendOptions }, previous)
  const html = (withHtml ? result.blocks : [])
    .map((block) => {
      const signature = `${block.text}\u0000${block.anchors}\u0000${result.references}`
      const cached = cache.get(signature)
      if (cached !== undefined) return cached
      const rendered = renderToStaticMarkup(block.render())
      cache.set(signature, rendered)
      return rendered
    })
    .join("")
  const blocks = result.blocks.map(({ key, text, anchors }) => ({ key, text, anchors }))
  return { result, seen: { blocks, references: result.references, html } }
}

// The link references come from a parse that doesn't append, since a fresh append-only parse shares the code under test.
const oneShot = (src: string, cache: Map<string, string>, withHtml = true) => ({
  ...snapshot(src, undefined, cache, withHtml).seen,
  references: markdownBlocks(src, { ...appendOptions, appendOnly: false }).references,
})

export { htmlCache, oneShot, snapshot }

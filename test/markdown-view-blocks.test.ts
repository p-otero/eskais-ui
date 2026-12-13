import { renderToStaticMarkup } from "react-dom/server"
import { expect, test } from "vitest"

import { markdownBlocks, type Parsed } from "@/components/ui/markdown-view-blocks"

const reply = [
  "## Plan",
  "",
  "Read the [guide][docs] first, then the [notes][later].",
  "",
  "[docs]: https://example.com/guide",
  "",
  "```ts",
  "const a = 1",
  "```",
  "",
  "- one",
  "- two",
  "",
  "  ## Plan",
  "",
  "> ## Quoted",
  "",
  "## Plan",
  "",
  "[later]: https://example.com/notes 'Notes'",
  "[docs]: https://example.com/second",
  "",
  "Setext heading",
  "===",
  "",
].join("\n")

const options = { appendOnly: true, taskLabel: "Task done" }

// Perf: the view renders a block again only when its text, anchors or the link references change, so a block's HTML
// is kept under those three, one cache per side; rendering every code block on each of hundreds of steps took seconds.
const htmlCache = () => new Map<string, string>()

const snapshot = (src: string, previous?: Parsed, cache = htmlCache()) => {
  const result = markdownBlocks(src, previous ? options : { ...options }, previous)
  const html = result.blocks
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
const oneShot = (src: string, cache: Map<string, string>) => ({
  ...snapshot(src, undefined, cache).seen,
  references: markdownBlocks(src, { ...options, appendOnly: false }).references,
})

test("a text that grows at its end gives what a fresh parse gives, token by token", () => {
  const [grownHtml, oneShotHtml] = [htmlCache(), htmlCache()]
  let previous: Parsed | undefined
  for (let end = 1; end <= reply.length; end += 3) {
    const src = reply.slice(0, end)
    const grown = snapshot(src, previous, grownHtml)
    previous = grown.result.parsed
    expect(grown.seen, `at ${String(end)}`).toEqual(oneShot(src, oneShotHtml))
  }
})

test("headings keep unique slugs in document order and references resolve from later blocks", () => {
  const { seen } = snapshot(reply)
  expect(seen.blocks.map((block) => block.anchors).filter(Boolean)).toEqual([
    "plan",
    "plan-1",
    "quoted",
    "plan-2",
    "setext-heading",
  ])
  expect(seen.html).toContain('href="https://example.com/notes"')
  expect(seen.html).toContain('href="https://example.com/guide"')
})

const tricky = [
  "Title",
  "===",
  "",
  "Read [the spec][spec] and [later][late].",
  "",
  "[spec]: https://example.com/spec",
  "[late]: https://example.com/late",
  "'A title on its own line'",
  "",
  "| Case | Before | After |",
  "| --- | :-: | --: |",
  "| one | `a|b` | **bold** |",
  "| two | [link](https://example.com/two) | ~~gone~~ |",
  "",
  "1. first",
  "2. second",
  "",
  "3. third, after a blank line",
  "   - nested",
  "",
  "     still the nested item",
  "",
  "- a list",
  "lazy continuation",
  "",
  "> quoted",
  "lazy quote",
  "> # Quoted heading",
  "",
  "~~~md",
  "a fence with a blank line",
  "",
  "```",
  "~~~",
  "",
  "    indented code",
  "",
  "<div>",
  "html block",
  "</div>",
  "",
  "Paragraph that becomes",
  "a heading",
  "---",
  "",
  "## Title",
  "",
  "## Title",
  "",
  "*emphasis* and **strong** and a [link that closes late](https://example.com/late-close).",
  "",
  "[spec]: https://example.com/ignored",
  "",
  "```ts",
  "const closed = true",
  "```",
  "",
  "Last paragraph with a hard  ",
  "break.",
].join("\n")

const chunkings: [string, (index: number) => number][] = [
  ["one character", () => 1],
  ["two characters", () => 2],
  ["seven characters", () => 7],
  ["one line", (index) => Math.max(1, tricky.indexOf("\n", index) + 1 - index)],
  ["uneven runs", (index) => 1 + ((index * 7919) % 23)],
]

test.each(chunkings)("streamed %s at a time, each step gives what a one-shot parse of that text gives", (_, size) => {
  const [grownHtml, oneShotHtml] = [htmlCache(), htmlCache()]
  let previous: Parsed | undefined
  let end = 0
  while (end < tricky.length) {
    end = Math.min(tricky.length, end + size(end))
    const src = tricky.slice(0, end)
    const grown = snapshot(src, previous, grownHtml)
    previous = grown.result.parsed
    expect(grown.seen, `at ${String(end)}`).toEqual(oneShot(src, oneShotHtml))
  }
})

test("a text that shrinks or changes before its last blocks parses again from where it changed", () => {
  const steps = [
    tricky,
    tricky.slice(0, tricky.indexOf("1. first")),
    `${tricky.slice(0, tricky.indexOf("## Title"))}# Another\n\n[late]: https://example.com/other\n`,
    `Changed at the start\n\n${tricky}`,
    "",
    tricky,
  ]
  let previous: Parsed | undefined
  for (const src of steps) {
    const grown = snapshot(src, previous)
    previous = grown.result.parsed
    expect(grown.seen).toEqual(snapshot(src).seen)
  }
})

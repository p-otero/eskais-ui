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

const snapshot = (src: string, previous?: Parsed) => {
  const result = markdownBlocks(src, { appendOnly: true, taskLabel: "Task done" }, previous)
  const html = result.blocks.map((block) => renderToStaticMarkup(block.render())).join("")
  return { result, seen: { blocks: result.blocks.map(({ key, text, anchors }) => ({ key, text, anchors })), html } }
}

test("a text that grows at its end gives what a fresh parse gives, token by token", () => {
  let previous: Parsed | undefined
  for (let end = 1; end <= reply.length; end += 3) {
    const src = reply.slice(0, end)
    const grown = snapshot(src, previous)
    previous = grown.result.parsed
    expect(grown.seen, `at ${String(end)}`).toEqual(snapshot(src).seen)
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

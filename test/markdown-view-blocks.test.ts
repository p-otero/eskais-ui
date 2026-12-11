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

const snapshot = (src: string, previous?: Parsed) => {
  const result = markdownBlocks(src, previous ? options : { ...options }, previous)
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
  let previous: Parsed | undefined
  let end = 0
  while (end < tricky.length) {
    end = Math.min(tricky.length, end + size(end))
    const src = tricky.slice(0, end)
    const grown = snapshot(src, previous)
    previous = grown.result.parsed
    expect(grown.seen, `at ${String(end)}`).toEqual(snapshot(src).seen)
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

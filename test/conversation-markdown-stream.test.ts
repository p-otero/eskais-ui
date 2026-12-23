import { expect, test } from "vitest"

import { settledMarkdown } from "@/components/ui/conversation-markdown-tail"
import type { Parsed } from "@/components/ui/markdown-view-blocks"

import { longReply } from "./helpers/long-reply"
import { htmlCache, oneShot, snapshot } from "./helpers/markdown-blocks"

test("streamed three characters at a time, each step of what a reply shows parses as a one-shot parse of it", () => {
  const [grownHtml, oneShotHtml] = [htmlCache(), htmlCache()]
  let previous: Parsed | undefined
  for (let end = 3; end < longReply.length + 3; end += 3) {
    const streamed = longReply.slice(0, end)
    const shown = settledMarkdown(streamed)
    // Perf: rendering each step's HTML on both sides was most of the test; it is compared where a line ends.
    const withHtml = streamed.length === longReply.length || /\n.{0,2}$/.test(streamed)
    const grown = snapshot(shown, previous, grownHtml, withHtml)
    previous = grown.result.parsed
    expect(grown.seen, `at ${String(end)}`).toEqual(oneShot(shown, oneShotHtml, withHtml))
  }
})

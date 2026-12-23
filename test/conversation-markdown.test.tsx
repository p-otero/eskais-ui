import { act, render, screen } from "@testing-library/react"
import { renderToString } from "react-dom/server"
import { expect, onTestFinished, test, vi } from "vitest"

import { loadParser } from "@/components/ui/code-highlight"
import { ConversationMarkdown, settledMarkdown } from "@/components/ui/conversation-markdown"
import { MarkdownView } from "@/components/ui/markdown-view"

import { axeViolations } from "./axe"
import { longReply } from "./helpers/long-reply"

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

test("links show where they really go, open apart with no referrer and never follow on press", async () => {
  const { container } = render(
    <ConversationMarkdown
      markdown={[
        "Read [the guide](https://docs.example.com/start).",
        "Pay at [paypal.com](https://paypa1.example/login).",
        "Lookalike: [shop](https://аpple.com/).",
        "Mail [the team](mailto:team@example.com).",
        "Spelled out: <https://example.org/a>",
      ].join("\n\n")}
    />,
  )
  const guide = screen.getByRole("link", { name: /the guide/ })
  expect(guide.getAttribute("href")).toBe("https://docs.example.com/start")
  expect(guide.textContent).toContain("docs.example.com")
  expect(guide.getAttribute("rel")?.split(" ").toSorted()).toEqual(["nofollow", "noopener", "noreferrer"])
  expect(guide.getAttribute("referrerpolicy")).toBe("no-referrer")
  expect(guide.getAttribute("target")).toBe("_blank")
  expect(guide.closest("[data-no-fast-link]")).not.toBeNull()

  const spoof = screen.getByRole("link", { name: /paypal\.com/ })
  expect(spoof.hasAttribute("data-mismatch")).toBe(true)
  expect(spoof.textContent).toContain("goes to")
  expect(spoof.textContent).toContain("paypa1.example")
  expect(screen.getByRole("link", { name: /shop/ }).textContent).toContain("xn--pple-43d.com")
  expect(screen.getByRole("link", { name: /the team/ }).textContent).toContain("team@example.com")
  expect(
    screen.getByRole("link", { name: /example\.org/ }).querySelector("[data-slot=conversation-markdown-destination]"),
  ).toBeNull()
  expect(await axeViolations(container)).toEqual([])
})

test("only http(s) and mailto become links; javascript, data, blob and relative ones stay text with their target", () => {
  const { container } = render(
    <ConversationMarkdown
      markdown={[
        "[run](javascript:alert(1))",
        "[data](data:text/html,hi)",
        "[blob](blob:https://example.com/x)",
        "[local](/settings)",
        "[call](tel:123)",
      ].join("\n\n")}
    />,
  )
  expect(container.querySelectorAll("a")).toHaveLength(0)
  expect(container.textContent).toContain("javascript:alert(1)")
  expect(container.textContent).toContain("/settings")
})

test("images load nothing: their alt text and destination show instead; raw HTML and wikilinks are text", () => {
  const { container } = render(
    <ConversationMarkdown
      markdown={[
        "![A chart](https://tracker.example/pixel.png)",
        '<img src="https://tracker.example/x.png" onerror="alert(1)">',
        'Inline <b onclick="x()">bold</b> and <script>alert(1)</script>',
        "See [[Secret page]] and ![[embed]]",
      ].join("\n\n")}
    />,
  )
  expect(container.querySelectorAll("img, script, b, iframe")).toHaveLength(0)
  const image = container.querySelector("[data-slot=conversation-markdown-image]")!
  expect(image.textContent).toContain("A chart")
  expect(image.textContent).toContain("https://tracker.example/pixel.png")
  expect(container.textContent).toContain("[[Secret page]]")
  expect(container.textContent).toContain('<img src="https://tracker.example/x.png"')
})

test("hidden characters in a destination are drawn", () => {
  const { container } = render(<ConversationMarkdown markdown={"![a](data\u202E:x)"} />)
  expect(container.textContent).toContain("U+202E")
})

test("MarkdownView keeps its default: images load and relative links follow", () => {
  const { container } = render(<MarkdownView markdown={"![a](https://example.com/a.png)\n\n[home](/)"} />)
  expect(container.querySelector("img")?.getAttribute("src")).toBe("https://example.com/a.png")
  expect(screen.getByRole("link", { name: "home" }).getAttribute("href")).toBe("/")
})

test("streaming: blocks already shown keep their elements while the reply grows", async () => {
  const first = "# Plan\n\nFirst we look.\n\n"
  const { container, rerender } = render(<ConversationMarkdown streaming markdown={`${first}Then we`} />)
  await settle()
  const heading = container.querySelector("h1")
  const paragraph = container.querySelectorAll("p")[0]
  for (const more of [" fix", " it", " and ship.\n\n- one", "\n- two", "\n\nDone."]) {
    rerender(<ConversationMarkdown streaming markdown={`${first}Then we${more}`} />)
    await settle()
  }
  rerender(<ConversationMarkdown markdown={`${first}Then we fix it and ship.\n\n- one\n- two\n\nDone.`} />)
  await settle()
  expect(container.querySelector("h1")).toBe(heading)
  expect(container.querySelectorAll("p")[0]).toBe(paragraph)
})

const markupOf = (element: Element) =>
  element.innerHTML.replaceAll(' data-painted=""', "").replaceAll(/_r_[\da-z]+_/g, "_r_")

// Spec: a render per three characters passed the 5 s timeout on a busy machine; conversation-markdown-stream.test.ts
// checks that parse without React. Each step here ends at a blank line, which still splits the loose list and the code.
// The parser loads first: landing between the two renders compared, it highlighted only one.
test("streaming up to each blank line ends as a one-shot render of the same reply", async () => {
  await act(() => loadParser("ts"))
  const { container, rerender } = render(<ConversationMarkdown streaming markdown="" />)
  let end = 0
  while (end < longReply.length) {
    const blankLine = longReply.indexOf("\n\n", end) + 2
    end = blankLine > 1 ? blankLine : longReply.length
    rerender(<ConversationMarkdown streaming markdown={longReply.slice(0, end)} />)
    if (end % 97 < 11) await settle()
  }
  await settle()
  const streamed = markupOf(container)
  rerender(<ConversationMarkdown markdown={longReply} />)
  await settle()
  const finished = markupOf(container)

  const once = render(<ConversationMarkdown streaming markdown={longReply} />)
  await settle()
  expect(streamed).toBe(markupOf(once.container))
  once.rerender(<ConversationMarkdown markdown={longReply} />)
  await settle()
  expect(finished).toBe(markupOf(once.container))
  expect(container.querySelectorAll("[data-slot=markdown-view-run]").length).toBeGreaterThan(1)
})

// Spec: frames run when the test says, not on jsdom's 16 ms timer, so a busy machine can't stretch the wait for them.
function holdFrames() {
  const frames = new Map<number, FrameRequestCallback>()
  let last = 0
  const request = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frames.set(++last, callback)
    return last
  })
  const cancel = vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id)
  })
  onTestFinished(() => {
    request.mockRestore()
    cancel.mockRestore()
  })
  return () => {
    const due = [...frames.values()]
    frames.clear()
    act(() => {
      for (const callback of due) callback(performance.now())
    })
  }
}

test("once painted, a reply lets the runs of blocks off screen skip rendering; a plain MarkdownView doesn't", () => {
  const frame = holdFrames()
  const reply = render(<ConversationMarkdown markdown={longReply} />)
  const plain = render(<MarkdownView markdown={longReply} />)
  const view = reply.container.querySelector("[data-slot=conversation-markdown]")
  expect(view?.hasAttribute("data-painted")).toBe(false)
  frame()
  expect(view?.hasAttribute("data-painted"), "after one frame the first render isn't painted yet").toBe(false)
  frame()
  expect(view?.hasAttribute("data-painted")).toBe(true)
  expect(view?.querySelector("[data-slot=markdown-view-run]")?.className).toContain("[content-visibility:auto]")
  expect(plain.container.querySelector("[data-painted]")).toBeNull()
  expect(plain.container.querySelector("[data-slot=markdown-view-run]")).toBeNull()
})

test("streaming: unfinished Markdown waits instead of flickering", () => {
  expect(settledMarkdown("See [the docs](https://exa")).toBe("See ")
  expect(settledMarkdown("Hello **bo")).toBe("Hello **bo**")
  expect(settledMarkdown("use `code")).toBe("use `code`")
  expect(settledMarkdown("Text\n-")).toBe("Text\n")
  expect(settledMarkdown("| a | b |\n|--")).toBe("")
  expect(settledMarkdown("| a | b |\n|---|---|\n| 1 | 2")).toBe("| a | b |\n|---|---|\n")
  expect(settledMarkdown("```js\nconst a = 1\n``")).toBe("```js\nconst a = 1\n")
  expect(settledMarkdown("2 * 3 = 6")).toBe("2 * 3 = 6")
  expect(settledMarkdown("snake_case")).toBe("snake_case")
  expect(settledMarkdown("Tom &am")).toBe("Tom ")
  expect(settledMarkdown("```\ncode [not a link")).toBe("```\ncode [not a link")
})

test("server render: no image element and no live link handlers", () => {
  const html = renderToString(
    <ConversationMarkdown markdown="![x](https://example.com/x.png) [a](https://example.com)" />,
  )
  expect(html).not.toContain("<img")
  expect(html).toMatch(/referrerpolicy="no-referrer"/i)
})

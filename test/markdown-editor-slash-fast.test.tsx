import { EditorView } from "@codemirror/view"
import { act, render } from "@testing-library/react"
import { beforeAll, expect, test } from "vitest"

import { MarkdownEditor } from "@/components/ui/markdown-editor"

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 10)))

function typeNow(view: EditorView, text: string) {
  for (const char of text) {
    const at = view.state.selection.main.head
    view.dispatch({ changes: { from: at, insert: char }, selection: { anchor: at + 1 }, userEvent: "input.type" })
  }
}

const pressEnter = (view: EditorView) =>
  view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))

test.each([
  ["/bullet", "- Hola"],
  ["/numbered", "1. Hola"],
  ["/task", "- [ ] Hola"],
  ["/quote", "> Hola"],
  ["/head", "# Hola"],
])("%s and Enter, typed before React renders the menu, insert that block", async (query, line) => {
  render(<MarkdownEditor label="Note" defaultValue={"intro\n\n"} />)
  await settle()
  const view = EditorView.findFromDOM(document.querySelector(".cm-editor") as HTMLElement)!
  act(() => {
    view.focus()
    view.dispatch({ selection: { anchor: view.state.doc.length } })
  })
  act(() => {
    typeNow(view, query)
    pressEnter(view)
    typeNow(view, "Hola")
  })
  await settle()
  expect(view.state.doc.line(view.state.doc.lines).text).toBe(line)
})

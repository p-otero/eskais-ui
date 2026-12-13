import { syntaxTree } from "@codemirror/language"
import { EditorSelection } from "@codemirror/state"
import { EditorView } from "@codemirror/view"
import { act, render } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest"

import { MarkdownEditor } from "@/components/ui/markdown-editor"

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})

let now = 0
beforeEach(() => {
  vi.spyOn(Date, "now").mockImplementation(() => (now += 1000))
})
afterEach(() => {
  vi.restoreAllMocks()
})

const editorView = () => EditorView.findFromDOM(document.querySelector(".cm-editor") as HTMLElement)!
const pressKey = (view: EditorView, key: string) =>
  act(() => {
    view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
  })

const filler = "Some words.\n\n".repeat(40)

test("the caret starts past a heading's marks while CodeMirror's parse is still behind", () => {
  const note = `---\ntitle: Atlas\n---\n${filler}# Atlas\n`
  render(<MarkdownEditor label="Note" defaultValue={note} />)
  const view = editorView()
  expect(syntaxTree(view.state).length).toBeLessThan(note.indexOf("# Atlas"))
  act(() => view.dispatch({ selection: EditorSelection.cursor(0) }))
  act(() => view.dispatch({ selection: EditorSelection.cursor(note.indexOf("# Atlas")) }))
  expect(view.state.selection.main.head).toBe(note.indexOf("# Atlas") + 2)
})

test("Tab nests a list item while CodeMirror's parse is still behind", () => {
  const note = `${filler}- one\n- two\n`
  render(<MarkdownEditor label="Note" defaultValue={note} />)
  const view = editorView()
  expect(syntaxTree(view.state).length).toBeLessThan(note.indexOf("- one"))
  act(() => view.dispatch({ selection: EditorSelection.cursor(note.length - 1) }))
  pressKey(view, "Tab")
  expect(view.state.sliceDoc(note.indexOf("- one"))).toBe("- one\n  - two\n")
})

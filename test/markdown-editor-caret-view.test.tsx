import { EditorView, type ViewUpdate } from "@codemirror/view"
import { act, render } from "@testing-library/react"
import { beforeAll, expect, test, vi } from "vitest"

import { MarkdownEditor } from "@/components/ui/markdown-editor"
import { caretStaysInView } from "@/components/ui/markdown-editor-state"
import { assumeType } from "@/lib/narrow"

beforeAll(() => {
  Range.prototype.getClientRects = () => assumeType<DOMRectList>([])
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})

type Overflow = { scroller: Element; by: number } | null
type Measure = { read: (view: EditorView) => Overflow; write?: (overflow: Overflow, view: EditorView) => void }

async function setup() {
  render(<MarkdownEditor label="Note" defaultValue={"intro\n\nmore"} />)
  await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
  const view = EditorView.findFromDOM(document.querySelector<HTMLElement>(".cm-editor")!)!
  const viewport = view.dom.closest<HTMLElement>("[data-slot=markdown-editor-viewport]")!
  // CodeMirror measured the caret below the viewport, which ends at 100 px.
  viewport.getBoundingClientRect = () => new DOMRect(0, 0, 400, 100)
  vi.spyOn(view, "coordsAtPos").mockReturnValue({ left: 10, right: 11, top: 102, bottom: 120 })
  const requests: Measure[] = []
  vi.spyOn(view, "requestMeasure").mockImplementation((request) => {
    if (request) requests.push(assumeType<Measure>(request))
  })
  const plugin = view.plugin(caretStaysInView)!
  // Lets the test say which of CodeMirror's update flags are set.
  const update = (flags: Partial<ViewUpdate> & { scrollIntoView?: boolean }) =>
    plugin.update(
      assumeType<ViewUpdate>({
        transactions: flags.scrollIntoView ? [{ scrollIntoView: true }] : [],
        selectionSet: false,
        docChanged: false,
        heightChanged: false,
        geometryChanged: false,
        viewportChanged: false,
        ...flags,
      }),
    )
  const runRequests = () => {
    for (const request of requests.splice(0)) request.write?.(request.read(view), view)
  }
  return { viewport, update, runRequests, requests }
}

test("after a key scrolls the caret into view, a height change that pushes it out brings it back", async () => {
  const { viewport, update, runRequests } = await setup()
  update({ scrollIntoView: true, selectionSet: true })
  update({ heightChanged: true })
  runRequests()
  expect(viewport.scrollTop).toBe(25)
})

test("a scroll the person makes, or a move that doesn't ask to scroll, lets the caret go", async () => {
  const { viewport, update, requests } = await setup()
  update({ scrollIntoView: true, selectionSet: true })
  viewport.parentElement!.dispatchEvent(new WheelEvent("wheel", { bubbles: true }))
  update({ heightChanged: true })
  expect(requests).toEqual([])

  update({ scrollIntoView: true, selectionSet: true })
  update({ selectionSet: true })
  update({ geometryChanged: true })
  expect(requests).toEqual([])
})

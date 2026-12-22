import { forceParsing } from "@codemirror/language"
import { EditorView } from "@codemirror/view"
import { act } from "@testing-library/react"

// Spec: CodeMirror parses for 20 ms of wall clock after each change and leaves the rest to an idle callback, so on a
// loaded machine the preview can read a tree that stops early. Each step parses the whole note before the test looks.
export function parsed(view: EditorView) {
  act(() => void forceParsing(view, view.state.doc.length, Number.POSITIVE_INFINITY))
}

export const editorView = () => EditorView.findFromDOM(document.querySelector(".cm-editor") as HTMLElement)!

/** Lets the editor's effects and timers run, then parses whatever editor is on the page. */
export async function settle() {
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  if (document.querySelector(".cm-editor")) parsed(editorView())
}

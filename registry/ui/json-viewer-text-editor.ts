import { defaultKeymap, history, historyKeymap } from "@codemirror/commands"
import {
  LRLanguage,
  bracketMatching,
  continuedIndent,
  foldInside,
  foldNodeProp,
  indentNodeProp,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language"
import { EditorState, StateEffect, StateField } from "@codemirror/state"
import {
  Decoration,
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view"
import { classHighlighter } from "@lezer/highlight"
import { parser } from "@lezer/json"

import type { JsonSyntaxError } from "@/components/ui/json-viewer-edit"

const jsonLanguage = LRLanguage.define({
  name: "json",
  parser: parser.configure({
    props: [
      indentNodeProp.add({
        Object: continuedIndent({ except: /^\s*\}/ }),
        Array: continuedIndent({ except: /^\s*\]/ }),
      }),
      foldNodeProp.add({ "Object Array": foldInside }),
    ],
  }),
  languageData: { indentOnInput: /^\s*[}\]]$/ },
})

const mono = "var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)"

// Workaround: CodeMirror injects its base theme unlayered, so Tailwind's layered utilities can't override it;
// this theme is injected the same way.
const jsonTextTheme = EditorView.theme({
  "&": {
    color: "var(--foreground)",
    backgroundColor: "transparent",
    fontSize: "inherit",
    flexGrow: "1",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: mono,
    lineHeight: "inherit",
    overflow: "visible",
  },
  ".cm-content": {
    caretColor: "var(--foreground)",
    padding: "var(--gap-inline) 0",
  },
  ".cm-line": { padding: "0 var(--item-padding-x)" },
  ".cm-gutters": {
    backgroundColor: "transparent",
    color: "var(--muted-foreground)",
    border: "none",
    borderInlineEnd: "1px solid var(--border)",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    padding: "0 var(--gap-inline) 0 var(--item-padding-x)",
    minWidth: "2ch",
  },
  ".cm-activeLine": {
    backgroundColor: "color-mix(in oklab, var(--foreground) 4%, transparent)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "transparent",
    color: "var(--foreground)",
  },
  ".cm-content ::selection, .cm-content::selection, &.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "color-mix(in oklab, var(--ring) 35%, transparent)",
  },
  ".cm-matchingBracket, &.cm-focused .cm-matchingBracket": {
    backgroundColor: "color-mix(in oklab, var(--ring) 20%, transparent)",
    outline: "1px solid color-mix(in oklab, var(--ring) 60%, transparent)",
  },
  ".cm-line[data-json-error]": {
    backgroundColor: "var(--destructive-soft)",
    boxShadow: "inset 2px 0 0 var(--destructive)",
  },
  ".tok-string": { color: "var(--syntax-string)" },
  ".tok-number": { color: "var(--syntax-number)" },
  ".tok-bool, .tok-null, .tok-atom, .tok-literal": { color: "var(--syntax-keyword)" },
  ".tok-propertyName": { color: "var(--syntax-property)" },
  ".tok-punctuation": { color: "var(--syntax-punctuation)" },
})

const setErrorAt = StateEffect.define<number | null>()

const errorLineMark = Decoration.line({
  attributes: { "data-json-error": "" },
})

const errorAt = StateField.define<number | null>({
  create: () => null,
  update(at, transaction) {
    let next = at === null ? null : transaction.changes.mapPos(at)
    for (const effect of transaction.effects) if (effect.is(setErrorAt)) next = effect.value
    return next
  },
  provide: (field) =>
    EditorView.decorations.from(field, (at) =>
      at === null ? Decoration.none : Decoration.set([errorLineMark.range(at)]),
    ),
})

type JsonTextEditorOptions = {
  parent: HTMLElement
  text: string
  label: string
  onText: (text: string) => void
}

/** CodeMirror over JSON text: highlighting, line numbers, brackets, indentation and its own undo. Tab leaves it. */
function createJsonTextEditor({ parent, text, label, onText }: JsonTextEditorOptions) {
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: text,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        drawSelection(),
        history(),
        indentOnInput(),
        bracketMatching(),
        jsonLanguage,
        syntaxHighlighting(classHighlighter),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorState.tabSize.of(2),
        EditorView.contentAttributes.of({
          "aria-label": label,
          "aria-multiline": "true",
          spellcheck: "false",
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) onText(update.state.doc.toString())
        }),
        jsonTextTheme,
        errorAt,
      ],
    }),
  })
  return {
    view,
    /** Puts text from outside in, as one change the editor can undo. */
    setText(next: string) {
      const current = view.state.doc.toString()
      if (current === next) return
      view.dispatch({ changes: { from: 0, to: current.length, insert: next } })
    },
    markError(error: JsonSyntaxError | null) {
      const at = error === null ? null : view.state.doc.lineAt(Math.min(error.offset, view.state.doc.length)).from
      if (at !== view.state.field(errorAt)) view.dispatch({ effects: setErrorAt.of(at) })
    },
    destroy: () => {
      view.destroy()
    },
  }
}

export { createJsonTextEditor }
export type { JsonTextEditorOptions }

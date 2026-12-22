"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"

import type { JsonSyntaxError } from "@/components/ui/json-viewer-edit"
import { createJsonTextEditor } from "@/components/ui/json-viewer-text-editor"

type JsonTextEditorProps = {
  text: string
  error: JsonSyntaxError | null
  /** The JSON the text stands for: a change from outside writes the text again. */
  value: unknown
  label: string
  onText: (text: string) => void
  onValue: (value: unknown) => void
}

/** Mounts CodeMirror on the element the returned ref gets, and keeps it in step with the viewer's text. */
function useJsonTextEditor({ text, error, value, label, onText, onValue }: JsonTextEditorProps) {
  const [parent, setParent] = useState<HTMLElement | null>(null)
  const editor = useRef<ReturnType<typeof createJsonTextEditor> | null>(null)
  const typed = useEffectEvent((next: string) => {
    onText(next)
  })
  const initial = useEffectEvent(() => text)
  useEffect(() => {
    if (!parent) return undefined
    const created = createJsonTextEditor({
      parent,
      text: initial(),
      label,
      onText: typed,
    })
    editor.current = created
    return () => {
      created.destroy()
      editor.current = null
    }
  }, [parent, label])
  useEffect(() => {
    editor.current?.setText(text)
  }, [text])
  useEffect(() => {
    editor.current?.markError(error)
  }, [error])
  const changed = useEffectEvent((next: unknown) => {
    onValue(next)
  })
  useEffect(() => {
    changed(value)
  }, [value])
  return setParent
}

export { useJsonTextEditor }
export type { JsonTextEditorProps }

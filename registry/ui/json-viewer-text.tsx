"use client"

import { CircleAlertIcon } from "lucide-react"

import type { JsonViewerLabels } from "@/components/ui/json-viewer-labels"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { useJsonTextEditor, type JsonTextEditorProps } from "@/components/ui/use-json-viewer-text"

const textFrameClassName =
  "flex max-h-96 min-h-0 flex-1 flex-col rounded-surface border border-border bg-card font-mono text-body-sm transition-colors duration-micro ease-standard has-[.cm-focused]:border-ring has-[.cm-focused]:ring-1 has-[.cm-focused]:ring-ring"

/** The JSON as text in CodeMirror, which loads only once the text mode opens. */
function JsonViewerText({ labels, ...editor }: Omit<JsonTextEditorProps, "label"> & { labels: JsonViewerLabels }) {
  const attach = useJsonTextEditor({ ...editor, label: labels.textEditor })
  const { error } = editor
  return (
    <div data-slot="json-viewer-text" className="flex min-h-0 flex-1 flex-col gap-inline">
      <ScrollArea data-agent-hidden="" className={textFrameClassName}>
        <ScrollAreaViewport className="flex h-auto min-h-0 flex-1 flex-col">
          <div ref={attach} data-slot="json-viewer-text-editor" className="flex min-h-24 flex-1 flex-col" />
        </ScrollAreaViewport>
        <ScrollAreaScrollbar data-agent-hidden="" className="top-(--surface-radius)! bottom-(--surface-radius)!" />
      </ScrollArea>
      <output
        data-slot="json-viewer-text-error"
        className="flex min-h-(--type-caption-leading) items-center gap-inline text-caption text-destructive empty:hidden"
      >
        {error && (
          <>
            <CircleAlertIcon aria-hidden="true" className="size-3.5 shrink-0" />
            {labels.syntaxError(error)}
          </>
        )}
      </output>
    </div>
  )
}

export { JsonViewerText }

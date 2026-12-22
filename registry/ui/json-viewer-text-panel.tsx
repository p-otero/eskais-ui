"use client"

import { Suspense, lazy, type ComponentProps } from "react"

import type { JsonViewerText as JsonViewerTextEditor } from "@/components/ui/json-viewer-text"

// Perf: CodeMirror loads only once the text mode opens, so the viewer's own chunk doesn't carry it.
const JsonViewerText = lazy(() =>
  import("@/components/ui/json-viewer-text").then((module) => ({ default: module.JsonViewerText })),
)

/** The text mode: the JSON as text at once, and the editor over it once CodeMirror has loaded. */
function JsonViewerTextPanel(props: ComponentProps<typeof JsonViewerTextEditor>) {
  return (
    <Suspense
      fallback={
        <pre
          data-slot="json-viewer-text-loading"
          className="m-0 flex max-h-96 min-h-24 flex-1 flex-col rounded-surface border border-border bg-card px-(--item-padding-x) py-inline font-mono text-body-sm whitespace-pre"
        >
          {props.text}
        </pre>
      }
    >
      <JsonViewerText {...props} />
    </Suspense>
  )
}

export { JsonViewerTextPanel }

import { useState } from "react"

import { MarkdownEditor } from "@/components/ui/markdown-editor"
import { MarkdownView } from "@/components/ui/markdown-view"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"

const EditorView = { edit: "edit", rendered: "rendered" } as const
type EditorView = (typeof EditorView)[keyof typeof EditorView]

const initial = `## Launch checklist

The **beta** ships when these are done:

- [x] Freeze the schema
- [ ] Rotate the deploy keys
- [ ] Write the _changelog_

Type / for blocks.
`

export default function LiveEditor() {
  const [markdown, setMarkdown] = useState(initial)
  const [view, setView] = useState<EditorView>(EditorView.edit)
  return (
    <div className="flex size-full min-w-0 flex-col gap-items">
      <SegmentedControl
        aria-label="Editor view"
        value={view}
        onValueChange={(next) => next && setView(next)}
        className="w-fit"
      >
        <SegmentedControlIndicator className="bg-background" />
        <SegmentedControlItem value="edit" className="data-checked:text-foreground data-checked:hover:text-foreground">
          Edit
        </SegmentedControlItem>
        <SegmentedControlItem
          value="rendered"
          className="data-checked:text-foreground data-checked:hover:text-foreground"
        >
          MarkdownView
        </SegmentedControlItem>
      </SegmentedControl>
      {view === EditorView.edit ? (
        <MarkdownEditor label="Launch checklist" value={markdown} onChange={setMarkdown} className="min-h-0 flex-1" />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-surface border">
          <ScrollArea className="min-h-0 flex-1">
            <ScrollAreaViewport>
              <div className="p-inset-surface">
                <MarkdownView markdown={markdown} aria-label="Rendered checklist" />
              </div>
            </ScrollAreaViewport>
            <ScrollAreaScrollbar />
          </ScrollArea>
        </div>
      )}
    </div>
  )
}

import { useState } from "react"

import { JsonViewer, type JsonViewerValueDetails } from "@/components/ui/json-viewer"
import { toast } from "@/components/ui/toast"

import { Section } from "../section"

const release = {
  name: "orbit-sync",
  version: "4.2.0",
  stable: true,
  deprecated: null,
  downloads: { week: 18234, month: 70411 },
  maintainers: [
    { handle: "kestrel", since: 2021 },
    { handle: "marlow", since: 2023 },
  ],
  files: Array.from({ length: 400 }, (_, at) => ({ path: `dist/chunk-${String(at)}.js`, bytes: 1024 + at * 37 })),
}

function JsonViewerSection() {
  const [value, setValue] = useState<unknown>(release)
  const [last, setLast] = useState<JsonViewerValueDetails | null>(null)
  return (
    <Section
      title="JSON viewer"
      description="A JSON value as a tree: keys and values in syntax tones, a search that opens the way to each match, Copy path and Copy value, and rows that virtualize past 200. With readOnly={false} it edits: Enter or a double click changes a value, F2 renames, Insert adds, Delete removes, Alt+↑/↓ reorder, Ctrl+Z undoes, and the Text tab edits the raw JSON in CodeMirror, loaded when it opens."
    >
      <div className="flex w-full max-w-2xl flex-col gap-items">
        <JsonViewer
          aria-label="Release manifest"
          readOnly={false}
          value={value}
          onValueChange={(next, details) => {
            setValue(next)
            setLast(details)
          }}
          onCopy={(_text, { path, target }) => {
            toast.success(`Copied the ${target} of ${path}`)
          }}
        />
        <output aria-label="Last change" className="text-caption text-muted-foreground">
          {last ? `${last.operation} ${last.path}` : "No changes yet"}
        </output>
      </div>
    </Section>
  )
}

export { JsonViewerSection }

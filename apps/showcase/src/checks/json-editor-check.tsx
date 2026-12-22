import { useState } from "react"

import { JsonViewer, type JsonViewerValueDetails } from "@/components/ui/json-viewer"

const order = {
  id: 1042,
  paid: true,
  note: null,
  customer: { name: "Rosa", city: "Lugo" },
  lines: ["tea", "cup", "pot"],
}

// Perf: 5,000 nodes: 1,000 records of four values each.
const big = Array.from({ length: 1000 }, (_, at) => ({
  id: at,
  name: `item ${String(at)}`,
  ok: at % 2 === 0,
  tags: [`t${String(at % 7)}`],
}))

function JsonEditorCheck() {
  const [last, setLast] = useState<JsonViewerValueDetails | null>(null)
  const [value, setValue] = useState<unknown>(order)
  return (
    <main className="flex max-w-3xl flex-col gap-group p-inset-surface">
      <h1 className="text-title">JSON editor</h1>
      <JsonViewer
        aria-label="Order"
        readOnly={false}
        value={value}
        defaultExpanded={["$.customer", "$.lines"]}
        onValueChange={(next, details) => {
          setValue(next)
          setLast(details)
        }}
      />
      <output aria-label="Order JSON" className="font-mono text-caption">
        {JSON.stringify(value)}
      </output>
      <output aria-label="Last change" className="text-caption">
        {last ? `${last.operation} ${last.path}` : ""}
      </output>
      <JsonViewer aria-label="Big" readOnly={false} defaultValue={big} expandDepth={1} />
    </main>
  )
}

export { JsonEditorCheck }

import { JsonViewer } from "@/components/ui/json-viewer"

const records = Array.from({ length: 1000 }, (_, at) => ({
  id: at,
  name: `item ${String(at)}`,
  ok: at % 2 === 0,
  tags: [`t${String(at % 7)}`],
}))

/** An editable JSON document of 5,000 nodes, every record open, to time moving through it and editing one value. */
function JsonViewerScenario() {
  return (
    <JsonViewer
      aria-label="Records"
      className="min-h-0 flex-1"
      readOnly={false}
      defaultValue={records}
      expandDepth={2}
    />
  )
}

export { JsonViewerScenario }

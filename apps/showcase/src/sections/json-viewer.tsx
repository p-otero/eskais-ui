import { JsonViewer } from "@/components/ui/json-viewer"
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
  return (
    <Section
      title="JSON viewer"
      description="A JSON value as a tree: keys and values in syntax tones, a search that opens the way to each match, Copy path and Copy value for the selected node, and rows that virtualize past 200."
    >
      <JsonViewer
        aria-label="Release manifest"
        value={release}
        onCopy={(_text, { path, target }) => {
          toast.success(`Copied the ${target} of ${path}`)
        }}
        className="w-full max-w-2xl"
      />
    </Section>
  )
}

export { JsonViewerSection }

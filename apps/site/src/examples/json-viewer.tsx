import { JsonViewer } from "@/components/ui/json-viewer"

const response = {
  status: 200,
  cached: false,
  etag: null,
  data: {
    station: "North Pier",
    readings: [
      { at: "06:00", tide: 1.8, wind: 12 },
      { at: "12:00", tide: 3.1, wind: 18 },
      { at: "18:00", tide: 0.9, wind: 9 },
    ],
  },
}

export default function JsonViewerDemo() {
  return (
    <JsonViewer
      aria-label="Tide response"
      readOnly={false}
      defaultValue={response}
      expandDepth={2}
      className="h-full w-full max-w-xl"
    />
  )
}

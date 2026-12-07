import { useState } from "react"

import { DocumentViewer } from "@/components/ui/document-viewer"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"

import bookUrl from "./document-viewer/book.xlsx?url"
import reportDocxUrl from "./document-viewer/report.docx?url"
import reportPdfUrl from "./document-viewer/report.pdf?url"

const csv = "region,quarter,revenue\nNorth,Q1,1250.50\nSouth,Q1,980\nNorth,Q2,1410\nSouth,Q2,1105.25\n"

const samples = {
  pdf: { source: reportPdfUrl, name: "report.pdf" },
  docx: { source: reportDocxUrl, name: "report.docx" },
  xlsx: { source: bookUrl, name: "book.xlsx" },
  csv: { source: new Blob([csv], { type: "text/csv" }), name: "revenue.csv" },
}

const isSample = (value: string): value is keyof typeof samples => value in samples

export default function DocumentViewerDemo() {
  const [format, setFormat] = useState<keyof typeof samples>("pdf")
  return (
    <div className="flex w-full flex-col gap-items">
      <SegmentedControl
        aria-label="Sample file"
        value={format}
        onValueChange={(next) => next && isSample(next) && setFormat(next)}
      >
        <SegmentedControlIndicator />
        <SegmentedControlItem value="pdf">PDF</SegmentedControlItem>
        <SegmentedControlItem value="docx">Word</SegmentedControlItem>
        <SegmentedControlItem value="xlsx">Workbook</SegmentedControlItem>
        <SegmentedControlItem value="csv">CSV</SegmentedControlItem>
      </SegmentedControl>
      <DocumentViewer source={samples[format].source} name={samples[format].name} className="h-120" />
    </div>
  )
}

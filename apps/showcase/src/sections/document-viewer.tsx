import { useState } from "react"

import { DocumentViewer, type DocumentSource } from "@/components/ui/document-viewer"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"

import { Section } from "../section"
import { bookUrl, legacyBookUrl, longPdf, ordersCsv, reportDocxUrl, reportPdfUrl } from "./document-fixtures"

type Sample = { label: string; name?: string; source: () => DocumentSource }

const samples: Record<string, Sample> = {
  pdf: { label: "PDF", name: "report.pdf", source: () => reportPdfUrl },
  docx: { label: "Word", name: "report.docx", source: () => reportDocxUrl },
  xlsx: { label: "XLSX", name: "book.xlsx", source: () => bookUrl },
  xls: { label: "XLS", name: "book.xls", source: () => legacyBookUrl },
  csv: { label: "CSV 100k", source: () => ordersCsv(100_000) },
  long: { label: "PDF 300 pages", source: () => longPdf(300) },
  doc: { label: "Legacy .doc", source: () => new File(["ÐÏ"], "minutes.doc") },
}

const isSample = (value: string): value is keyof typeof samples => value in samples

function DocumentViewerSection() {
  const [chosen, setChosen] = useState<{ key: string; source: DocumentSource }>(() => ({
    key: "pdf",
    source: reportPdfUrl,
  }))
  return (
    <Section
      title="Document viewer"
      description="PDF, Word, XLSX, XLS and CSV in one viewer: page n of N or sheet tabs, zoom, find, download and full screen. Each format loads its renderer when one opens."
    >
      <div className="flex w-full flex-col gap-items">
        <SegmentedControl
          aria-label="Sample file"
          value={chosen.key}
          onValueChange={(key) => {
            if (key && isSample(key)) setChosen({ key, source: samples[key]!.source() })
          }}
        >
          <SegmentedControlIndicator />
          {Object.entries(samples).map(([key, sample]) => (
            <SegmentedControlItem key={key} value={key}>
              {sample.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        <DocumentViewer source={chosen.source} name={samples[chosen.key]?.name} className="h-144 w-full" />
      </div>
    </Section>
  )
}

export { DocumentViewerSection }

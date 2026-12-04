import { lazy } from "react"

import { spreadsheetsCode, transportsCode, uploadCode, uploadHookCode } from "./files-samples"
import { exportExamples, importExamples, uploadExamples } from "./examples/files"
import { Gallery, LivePreview } from "./gallery"
import { Code, H2, H3, P, Pre, Ul } from "../../docs/prose"

const UploadDemo = lazy(() => import("../../examples/resource-upload"))

export function AppSdkFiles() {
  return (
    <>
      <H2 id="uploads">Files and uploads</H2>
      <P>
        <Code>defineUpload</Code> says what a field takes (<Code>accept</Code>, <Code>maxSize</Code>,{" "}
        <Code>maxFiles</Code>, <Code>validate</Code>), what runs in the browser first (<Code>transform</Code>) and how
        the file reaches storage. Each file is sent as it&apos;s chosen, with its progress, Cancel and Retry, and the
        record keeps the reference the transport resolves with, never the bytes.
      </P>
      <Pre code={uploadCode} />
      <Ul>
        <li>
          A signed URL and a multipart POST send with <Code>XMLHttpRequest</Code>, the one browser API that reports
          upload progress. The multipart request carries the session&apos;s token and an <Code>Idempotency-Key</Code>.
        </li>
        <li>
          A failed send retries with backoff through the same machinery as <Code>defineErrors</Code>, with one
          idempotency key per file for every try; <Code>forbidden</Code> or <Code>validation</Code> fail at once.
        </li>
        <li>
          A file left out says why in the catalog&apos;s language (<Code>upload.issues.*</Code>): its type, its size,
          how many files the field holds, or your <Code>validate</Code>&apos;s reason.
        </li>
        <li>
          <Code>ResourceForm</Code> draws a field with <Code>upload</Code> as <Code>ResourceUpload</Code>; agents{" "}
          <Code>cancel</Code>, <Code>retry</Code> and <Code>remove</Code> files through its group, and get why when they
          can&apos;t.
        </li>
      </Ul>
      <H3 id="uploads-transports">Other transports</H3>
      <Pre code={transportsCode} />
      <H3 id="uploads-hook">Your own control</H3>
      <Pre code={uploadHookCode} />
      <LivePreview label="Upload preview">
        <UploadDemo />
      </LivePreview>
      <Gallery id="uploads-examples" title="Upload examples" examples={uploadExamples} />
      <H2 id="spreadsheets">Excel import and export</H2>
      <P>
        Import reads <Code>.xlsx</Code> as well as CSV, with no dependency: the zip through the platform&apos;s{" "}
        <Code>DecompressionStream</Code>, the XML with a careful scan, so it runs in Node too. Shared and inline
        strings, numbers, booleans and dates (the 1900 system with its leap day that never was, and 1904) come in as a
        CSV&apos;s cells would, and a workbook with more sheets lets the person choose one. Export writes a workbook
        with <Code>CompressionStream</Code> from the table&apos;s own columns and their labels in the app&apos;s
        language. Both load on first use, so a CSV-only app never downloads them.
      </P>
      <Pre code={spreadsheetsCode} />
      <Gallery id="spreadsheets-import-examples" title="Import examples" examples={importExamples} />
      <Gallery id="spreadsheets-export-examples" title="Export examples" examples={exportExamples} />
    </>
  )
}

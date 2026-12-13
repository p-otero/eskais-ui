import { lazy } from "react"

import {
  dryRunCode,
  rawUploadCode,
  spreadsheetsCode,
  transportsCode,
  uploadCode,
  uploadHookCode,
} from "./files-samples"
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
      <H3 id="uploads-raw">A raw PUT that answers with the record</H3>
      <P>
        Some servers take the file itself on the record&apos;s own URL and answer with the updated record:{" "}
        <Code>PUT /api/products/7/image</Code> with the image&apos;s bytes. The <Code>raw</Code> transport sends the
        file as the body with its type, to <Code>url(file, target)</Code>, where <Code>target</Code> is the id the field
        was given. With <Code>resource</Code>, the answer is written into that resource&apos;s cache, so the
        product&apos;s page and every list show the new image without a reload.
      </P>
      <Pre code={rawUploadCode} />
      <P>
        When the contract words its own refusals, keep the upload and give it <Code>issues</Code>: a <Code>msg()</Code>{" "}
        per refusal, which gets the file&apos;s name and the limit (&quot;Image must be 2 MB or smaller.&quot;).{" "}
        <Code>ResourceUpload</Code> takes <Code>labels</Code> for the picker and the remove button and <Code>alt</Code>,
        so a stored image reads as the product&apos;s name.
      </P>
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
      <H3 id="import-dry-run">A server&apos;s dry run</H3>
      <P>
        When the server validates the whole file itself, first in a dry run and then saving every row or none, give the
        import a <Code>server</Code>. The preview adds the server&apos;s errors to the rows they name, next to the
        schema&apos;s, and says how many records it would create and update; Import then commits once. A commit refused
        with errors like <Code>rows[2].sku</Code> lists them by the file&apos;s line.
      </P>
      <P>
        A server that decides what each row does returns <Code>actions</Code> from its check, and every row of the dry
        run gets its <Code>action</Code>, create or update. For an upsert whose update rows carry only the fields they
        change, <Code>localCheck: false</Code> leaves every row to the server instead of the create schema.
      </P>
      <Pre code={dryRunCode} />
      <Gallery id="spreadsheets-export-examples" title="Export examples" examples={exportExamples} />
    </>
  )
}

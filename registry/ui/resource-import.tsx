"use client"

import {
  FileFormat,
  invalidRowsText,
  ResourceAction,
  valueAt,
  unavailableError,
  type CsvTable,
  type Import,
  type ImportFile,
  type ImportMapping,
  type ImportDryRun,
  type ImportSummary,
  type StandardIssue,
} from "@eskais/app-sdk"
import { invalidateResource as refresh, useResourceLayer } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { UploadIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { frameProps, type DialogButtonsProps } from "@/components/ui/dialog-window"
import { FileUpload } from "@/components/ui/file-input"
import { Progress, ProgressLabel, ProgressTrack, ProgressIndicator } from "@/components/ui/progress"
import { issueFromSchema, resolveFormMessage } from "@/components/ui/form-messages"
import { reasonOf, relationContext } from "@/components/ui/resource-kit"
import { resourceImport, type ResourceImportHandle } from "@/components/ui/resource-import-primitive"
import { Select } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import { downloadCsv, previewText } from "@/components/ui/resource-import-preview"
import { isRecord } from "@/lib/narrow"

const { Root: ImportRoot } = createParts(resourceImport, { root: "span" })

const ImportStage = { file: "file", map: "map", preview: "preview", run: "run", done: "done" } as const
type ImportStage = (typeof ImportStage)[keyof typeof ImportStage]

const skip = "$skip"
const previewRows = 20

type ResourceImportProps<T, Id, F> = {
  importer: Import<T, Id, F>
  /** The trigger's content; "Import file" by default ("Import CSV" when the importer only takes CSV). */
  trigger?: ReactNode
  onDone?: (summary: ImportSummary) => void
} & DialogButtonsProps

/**
 * Imports a CSV or `.xlsx` file into a resource: pair columns with fields, preview the rows checked with the schema
 * (and the server's dry run, with the importer's `server`), and save the valid ones in batches or in one commit.
 * Agents use "Customers import": `import({ rows })`, refused with how many rows are invalid and the first three.
 */
function ResourceImport<T, Id, F>({
  importer,
  trigger,
  onDone,
  closeButton,
  maximizable,
  dialogLabels,
}: ResourceImportProps<T, Id, F>) {
  const { labels, session, localeCode: locale, i18n, resource } = useResourceLayer(importer.resource)
  const client = useQueryClient()
  const other = resource.label(2)
  const [open, setOpen] = useState(false)
  const [stage, setStage] = useState<ImportStage>(ImportStage.file)
  const [table, setTable] = useState<CsvTable | undefined>()
  const [source, setSource] = useState<{ file: File; read: ImportFile } | undefined>()
  const [mapping, setMapping] = useState<ImportMapping>({})
  const [preview, setPreview] = useState<ImportDryRun<T> | undefined>()
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [summary, setSummary] = useState<ImportSummary | undefined>()
  const [problem, setProblem] = useState<string | undefined>()
  const [controller, setController] = useState<AbortController | undefined>()
  const refused = reasonOf(resource.check(ResourceAction.import, undefined, { session, notAllowed: labels.notAllowed }))
  const fields = importer.fields(i18n)

  const reset = () => {
    setStage(ImportStage.file)
    setTable(undefined)
    setSource(undefined)
    setPreview(undefined)
    setSummary(undefined)
    setProblem(undefined)
  }

  const showTable = (read: ImportFile) => {
    if (read.table.rows.length === 0) {
      setProblem(labels.importNoRows)
      return false
    }
    setProblem(undefined)
    setTable(read.table)
    setMapping(importer.match(read.table.header, i18n))
    return true
  }

  const choose = async (file: File | undefined) => {
    if (!file) return
    const read = await importer.readFile(file).catch(() => undefined)
    if (!read) {
      setProblem(labels.importUnreadable)
      return
    }
    setSource({ file, read })
    if (showTable(read)) setStage(ImportStage.map)
  }

  const chooseSheet = async (sheet: string) => {
    if (!source) return
    const read = await importer.readFile(source.file, { sheet }).catch(() => undefined)
    if (!read) {
      setProblem(labels.importUnreadable)
      return
    }
    setSource({ file: source.file, read })
    showTable(read)
  }

  const check = async () => {
    if (!table) return
    const checked = await importer.check(importer.recordsOf(table, mapping), 2, checking)
    setPreview(await importer.dryRun(checked, { signal: new AbortController().signal, session }))
    setStage(ImportStage.preview)
  }

  const run = async () => {
    if (!preview) return
    const stop = new AbortController()
    setController(stop)
    setStage(ImportStage.run)
    const result = await importer.run(preview.valid, {
      signal: stop.signal,
      session,
      onProgress: (done, total) => {
        setProgress({ done, total })
      },
    })
    setController(undefined)
    setSummary(result)
    setStage(ImportStage.done)
    void refresh(client, resource)
    onDone?.(result)
  }

  const checking = {
    describe: (issue: StandardIssue, values: unknown) =>
      resolveFormMessage(issueFromSchema(issue, values), labels.issues),
    missing: labels.missingRecord,
    context: { ...relationContext(client, session), signal: new AbortController().signal, session },
  }

  const backToMap = () => {
    setStage(ImportStage.map)
  }
  const failedInPreview = (error: unknown) => {
    failed(error, ImportStage.preview)
  }
  const failed = (error: unknown, back?: ImportStage) => {
    toast.error(labels.failed, { description: error instanceof Error ? error.message : undefined })
    if (back) setStage(back)
  }

  const handle: ResourceImportHandle = {
    gate: () => refused,
    async import(args) {
      const rows: unknown = isRecord(args) ? args.rows : args
      if (!Array.isArray(rows)) throw unavailableError("import", "it needs { rows }")
      const read = await importer.check(rows, 1, checking)
      const checked = await importer.dryRun(read, { signal: new AbortController().signal, session })
      if (checked.invalid.length > 0) throw new Error(`import isn't valid: ${invalidRowsText(checked.invalid)}.`)
      const result = await importer.run(checked.valid, { signal: new AbortController().signal, session })
      void refresh(client, resource)
      return result
    },
  }

  const shown = fields.filter((field) => Object.values(mapping).includes(field.key))
  const fieldOptions = [
    { value: skip, label: labels.skipColumn },
    ...fields.map((field) => ({ value: field.key, label: field.label })),
  ]

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && stage === ImportStage.run) return
          setOpen(next)
          if (!next) reset()
        }}
      >
        <DialogTrigger
          variant="outline"
          size="sm"
          disabled={refused !== undefined}
          focusableWhenDisabled={refused !== undefined}
          tooltip={refused}
        >
          {trigger ?? (
            <>
              <UploadIcon />
              {importer.formats.length === 1 && importer.formats[0] === FileFormat.csv
                ? labels.importCsv
                : labels.importFile}
            </>
          )}
        </DialogTrigger>
        <DialogBackdrop />
        <DialogContent
          size="lg"
          data-slot="resource-import"
          {...frameProps({ closeButton, maximizable, dialogLabels })}
        >
          <DialogHeader>
            <DialogTitle>{labels.importTitle(other)}</DialogTitle>
            {preview && stage === ImportStage.preview ? (
              <DialogDescription>
                {labels.importReady(preview.valid.length, preview.invalid.length, locale)}
                {preview.created === undefined || preview.updated === undefined
                  ? null
                  : ` · ${labels.importPlanned(preview.created, preview.updated, locale)}`}
              </DialogDescription>
            ) : null}
          </DialogHeader>
          <DialogBody>
            {stage === ImportStage.file ? (
              <FileUpload
                title={labels.dropFile}
                browseLabel={labels.browseFiles}
                accept={[...importer.accept]}
                onValueChange={(files) => void choose(files[0])}
                locale={locale}
              />
            ) : null}
            {stage === ImportStage.map && source && source.read.sheets.length > 1 ? (
              <Select
                aria-label={labels.sheet}
                size="sm"
                options={source.read.sheets.map((sheet) => ({ value: sheet, label: sheet }))}
                value={source.read.sheet ?? null}
                onValueChange={(sheet) => {
                  if (sheet !== null) void chooseSheet(sheet)
                }}
                triggerProps={{ className: "w-48" }}
              />
            ) : null}
            {(stage === ImportStage.file || stage === ImportStage.map) && problem !== undefined ? (
              <p role="alert" className="text-body-sm text-destructive">
                {problem}
              </p>
            ) : null}
            {stage === ImportStage.map && table ? (
              <ul data-slot="resource-import-columns" className="flex flex-col gap-items">
                {table.header.map((column, index) => (
                  <li key={column} className="flex flex-wrap items-center gap-items">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium">{column}</span>
                      <span className="truncate text-caption text-muted-foreground">{table.rows[0]?.[index]}</span>
                    </span>
                    <Select
                      aria-label={labels.columnField(column)}
                      size="sm"
                      options={fieldOptions}
                      value={mapping[column] ?? skip}
                      onValueChange={(key) => {
                        setMapping((current) => ({
                          ...current,
                          [column]: key === skip || key === null ? undefined : key,
                        }))
                      }}
                      triggerProps={{ className: "w-48" }}
                    />
                  </li>
                ))}
              </ul>
            ) : null}
            {stage === ImportStage.preview && preview ? (
              <Table aria-label={labels.importTitle(other)}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{labels.line}</TableHead>
                    {shown.map((field) => (
                      <TableHead key={field.key}>{field.label}</TableHead>
                    ))}
                    <TableHead>{labels.errorColumn}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.rows.slice(0, previewRows).map((row) => (
                    <TableRow key={row.line} data-invalid={row.issues.length > 0 ? "" : undefined}>
                      <TableCell>{row.line}</TableCell>
                      {shown.map((field) => {
                        const value = valueAt(row.values, field.key)
                        const wrong = row.issues.some((issue) => issue.field === field.key)
                        return (
                          <TableCell key={field.key} className={wrong ? "text-destructive" : undefined}>
                            {row.titles?.[field.key] ?? previewText(field, value)}
                          </TableCell>
                        )
                      })}
                      <TableCell className="text-destructive">
                        {row.issues
                          .map((issue) => (issue.field === "" ? issue.message : `${issue.field}: ${issue.message}`))
                          .join("; ")}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : null}
            {stage === ImportStage.run ? (
              <Progress value={progress.total === 0 ? null : Math.round((progress.done / progress.total) * 100)}>
                <ProgressLabel>{labels.importing(progress.done, progress.total, locale)}</ProgressLabel>
                <ProgressTrack>
                  <ProgressIndicator />
                </ProgressTrack>
              </Progress>
            ) : null}
            {stage === ImportStage.done && summary ? (
              <div data-slot="resource-import-summary" className="flex flex-col gap-items">
                <output>
                  {labels.importSummary(
                    {
                      created: summary.created,
                      updated: summary.updated,
                      failed: summary.failed.length,
                      cancelled: summary.cancelled,
                    },
                    locale,
                  )}
                </output>
                {summary.failed.length > 0 ? (
                  <ul className="flex flex-col gap-inline text-body-sm text-destructive">
                    {summary.failed.slice(0, 10).map((failure) => (
                      <li key={failure.line}>
                        {labels.line} {failure.line}: {failure.error.message}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </DialogBody>
          <DialogFooter>
            {stage === ImportStage.map ? (
              <>
                <Button variant="ghost" onClick={reset}>
                  {labels.back}
                </Button>
                <Button onClick={() => void check().catch(failed)}>{labels.next}</Button>
              </>
            ) : null}
            {stage === ImportStage.preview && preview ? (
              <>
                <Button variant="ghost" onClick={backToMap}>
                  {labels.back}
                </Button>
                {preview.invalid.length > 0 ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      downloadCsv(
                        `${resource.key}-errors.csv`,
                        importer.errorsCsv(preview.invalid, labels.errorColumn, labels.line),
                      )
                    }}
                  >
                    {labels.downloadErrors}
                  </Button>
                ) : null}
                <Button
                  disabled={preview.valid.length === 0}
                  data-agent-confirm={labels.importRows(preview.valid.length, locale)}
                  onClick={() => void run().catch(failedInPreview)}
                >
                  {labels.importRows(preview.valid.length, locale)}
                </Button>
              </>
            ) : null}
            {stage === ImportStage.run ? (
              <Button variant="outline" onClick={() => controller?.abort()}>
                {labels.stop}
              </Button>
            ) : null}
            {stage === ImportStage.done ? (
              <Button
                onClick={() => {
                  setOpen(false)
                  reset()
                }}
              >
                {labels.close}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ImportRoot
        handle={handle}
        aria-label={labels.importTool(other)}
        data-slot="resource-import-agent"
        className="sr-only"
      />
    </>
  )
}

export { ResourceImport }
export type { ResourceImportProps }

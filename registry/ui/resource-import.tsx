"use client"

import { DecisionKind, importLabelsOf, ResourceAction, type Decision } from "@eskais/app-sdk"
import { exportMediaType, valueAt } from "@eskais/app-sdk/blocks"
import {
  saveFile,
  type CsvTable,
  type Import,
  type ImportDryRun,
  type ImportFile,
  type ImportMapping,
  type ImportSummary,
} from "@eskais/app-sdk/files"
import { invalidateResource as refresh } from "@eskais/app-sdk/react"
import { useFormat, useLabels, useResourceLayer } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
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
import { importLabel } from "@/components/ui/resource-import-label"
import { useOpenOnceDrawn } from "@/components/ui/use-lazy-trigger"
import { frameProps, type DialogButtonsProps } from "@/components/ui/dialog-window"
import { FileUpload } from "@/components/ui/file-input"
import { Progress, ProgressLabel, ProgressTrack, ProgressIndicator } from "@/components/ui/progress"
import { importChecking, ResourceImportAgent } from "@/components/ui/resource-import-agent"
import { Select } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import { previewText, summaryTexts } from "@/components/ui/resource-import-preview"
import { permitted } from "@/components/ui/resource-kit"

function decisionReason(decision: Decision): string | undefined {
  return decision.kind === DecisionKind.allowed ? undefined : decision.reason
}

const ImportStage = { file: "file", map: "map", preview: "preview", run: "run", done: "done" } as const
type ImportStage = (typeof ImportStage)[keyof typeof ImportStage]

const skip = "$skip"
const previewRows = 20
type ResourceImportProps<T, Id, F> = {
  importer: Import<T, Id, F>
  /** The trigger's content; "Import file" by default ("Import CSV" when the importer only takes CSV). */
  trigger?: ReactNode
  /** Opens as it mounts, for the press that brought it. */
  defaultOpen?: boolean
  /**
   * Called with the import's summary once it ends. Not an action's `onSuccess` (`{ action, id, result, is }`): an
   * import runs no action, so there is none to name or narrow by.
   */
  onSuccess?: (summary: ImportSummary) => void
} & DialogButtonsProps

/**
 * Imports a CSV or `.xlsx` file into a resource: pair columns with fields, preview the rows checked with the schema
 * (and the server's dry run, with the importer's `server`), and save the valid ones in batches or in one commit.
 * Agents use "Customers import": `import({ rows })`, refused with how many rows are invalid and the first three.
 */
function ResourceImport<T, Id, F>({
  importer,
  trigger,
  defaultOpen = false,
  onSuccess,
  closeButton,
  maximizable,
  dialogLabels,
}: ResourceImportProps<T, Id, F>) {
  const { labels, session, audit, errors, localeCode, locale, resource } = useResourceLayer(importer.resource)
  const importLabels = useLabels(importLabelsOf, resource)
  const fmt = useFormat()
  const client = useQueryClient()
  const other = resource.label(2)
  const [open, setOpen] = useState(defaultOpen)
  const isOpen = useOpenOnceDrawn(open)
  const [stage, setStage] = useState<ImportStage>(ImportStage.file)
  const [table, setTable] = useState<CsvTable | undefined>()
  const [source, setSource] = useState<{ file: File; read: ImportFile } | undefined>()
  const [mapping, setMapping] = useState<ImportMapping>({})
  const [preview, setPreview] = useState<ImportDryRun<T> | undefined>()
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [summary, setSummary] = useState<ImportSummary | undefined>()
  const [problem, setProblem] = useState<string | undefined>()
  const [controller, setController] = useState<AbortController | undefined>()
  const refused = decisionReason(
    resource.check(ResourceAction.import, undefined, { session, notAllowed: labels.notAllowed }),
  )
  const fields = permitted(importer.fields(locale), session)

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
      setProblem(importLabels.importNoRows)
      return false
    }
    setProblem(undefined)
    setTable(read.table)
    const known = new Set(fields.map((field) => field.key))
    const matched = Object.entries(importer.match(read.table.header, locale))
    setMapping(Object.fromEntries(matched.filter(([, key]) => key === undefined || known.has(key))))
    return true
  }

  const choose = async (file: File | undefined) => {
    if (!file) return
    const read = await importer.readFile(file).catch(() => undefined)
    if (!read) {
      setProblem(importLabels.importUnreadable)
      return
    }
    setSource({ file, read })
    if (showTable(read)) setStage(ImportStage.map)
  }

  const chooseSheet = async (sheet: string) => {
    if (!source) return
    const read = await importer.readFile(source.file, { sheet }).catch(() => undefined)
    if (!read) {
      setProblem(importLabels.importUnreadable)
      return
    }
    setSource({ file: source.file, read })
    showTable(read)
  }

  const check = async () => {
    if (!table) return
    const checked = await importer.check(importer.recordsOf(table, mapping), 2, importChecking(client, labels, session))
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
      audit,
      onProgress: (done, total) => {
        setProgress({ done, total })
      },
    })
    setController(undefined)
    setSummary(result)
    setStage(ImportStage.done)
    void refresh(client, resource)
    onSuccess?.(result)
  }

  const backToMap = () => {
    setStage(ImportStage.map)
  }
  const failedInPreview = (error: unknown) => {
    failed(error, ImportStage.preview)
  }
  const failed = (error: unknown, back?: ImportStage) => {
    toast.error(labels.failed, { description: errors.text(errors.classify(error), locale, labels.errors) })
    if (back) setStage(back)
  }

  const leftOut = preview?.valid.reduce((total, row) => total + (row.leftOut?.length ?? 0), 0) ?? 0
  const said =
    summary &&
    summaryTexts(summary, {
      labels: importLabels,
      fieldLabel: (path) => resource.fieldLabel(path),
      locale: localeCode,
    })
  const shown = fields.filter((field) => Object.values(mapping).includes(field.key))
  const fieldOptions = [
    { value: skip, label: importLabels.skipColumn },
    ...fields.map((field) => ({ value: field.key, label: field.label })),
  ]

  return (
    <>
      <Dialog
        open={isOpen}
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
              {importLabel(labels, importer)}
            </>
          )}
        </DialogTrigger>
        <DialogBackdrop />
        <DialogContent size="lg" {...frameProps({ closeButton, maximizable, dialogLabels })}>
          <DialogHeader>
            <DialogTitle>{importLabels.importTitle(other)}</DialogTitle>
            {preview && stage === ImportStage.preview ? (
              <DialogDescription>
                {importLabels.importReady(preview.valid.length, preview.invalid.length, localeCode)}
                {leftOut === 0 ? null : ` · ${importLabels.importLeftOut(leftOut, localeCode)}`}
                {preview.created === undefined || preview.updated === undefined
                  ? null
                  : ` · ${importLabels.importPlanned(preview.created, preview.updated, localeCode)}`}
              </DialogDescription>
            ) : null}
          </DialogHeader>
          <DialogBody>
            {stage === ImportStage.file ? (
              <FileUpload
                title={labels.dropFile}
                description={labels.fileColumns(
                  fields
                    .map((field) => (field.required && field.ruled !== true ? `${field.label}*` : field.label))
                    .join(", "),
                )}
                labels={{ browse: labels.browseFiles }}
                accept={[...importer.accept]}
                onValueChange={(files) => void choose(files[0])}
                locale={localeCode}
              />
            ) : null}
            {stage === ImportStage.map && source && source.read.sheets.length > 1 ? (
              <Select
                aria-label={importLabels.sheet}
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
                      aria-label={importLabels.columnField(column)}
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
              <Table aria-label={importLabels.importTitle(other)}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{importLabels.line}</TableHead>
                    {shown.map((field) => (
                      <TableHead key={field.key}>{field.label}</TableHead>
                    ))}
                    <TableHead>{importLabels.errorColumn}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.rows.slice(0, previewRows).map((row) => (
                    <TableRow key={row.line} data-invalid={row.issues.length > 0 ? "" : undefined}>
                      <TableCell>{row.line}</TableCell>
                      {shown.map((field) => {
                        const value = valueAt(row.values, field.key)
                        const wrong = row.issues.some((issue) => issue.field === field.key)
                        const omitted = row.leftOut?.filter((path) => path.split(".")[0] === field.key).length ?? 0
                        return (
                          <TableCell key={field.key} className={wrong ? "text-destructive" : undefined}>
                            {row.titles?.[field.key] ??
                              previewText(field, value, { ...row.values, ...row.related }, fmt)}
                            {omitted === 0 ? null : (
                              <span className="block text-caption text-muted-foreground">
                                {importLabels.importLeftOut(omitted, localeCode)}
                              </span>
                            )}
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
                <ProgressLabel>{importLabels.importing(progress.done, progress.total, localeCode)}</ProgressLabel>
                <ProgressTrack>
                  <ProgressIndicator />
                </ProgressTrack>
              </Progress>
            ) : null}
            {stage === ImportStage.done && summary && said ? (
              <div data-slot="resource-import-summary" className="flex flex-col gap-items">
                <output>{said.counts}</output>
                {said.leftOut.length > 0 ? (
                  <ul data-slot="resource-import-left-out" className="flex flex-col gap-inline text-body-sm">
                    {said.leftOut.map((text) => (
                      <li key={text}>{text}</li>
                    ))}
                  </ul>
                ) : null}
                {summary.failed.length > 0 ? (
                  <ul className="flex flex-col gap-inline text-body-sm text-destructive">
                    {summary.failed.slice(0, 10).map((failure) => (
                      <li key={failure.line}>
                        {importLabels.line} {failure.line}: {failure.error.message}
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
                      const csv = importer.errorsCsv(preview.invalid, importLabels.errorColumn, importLabels.line)
                      saveFile(new Blob([csv], { type: exportMediaType.csv }), `${resource.key}-errors.csv`)
                    }}
                  >
                    {importLabels.downloadErrors}
                  </Button>
                ) : null}
                <Button
                  disabled={preview.valid.length === 0}
                  data-agent-confirm={importLabels.importRows(preview.valid.length, localeCode)}
                  onClick={() => void run().catch(failedInPreview)}
                >
                  {importLabels.importRows(preview.valid.length, localeCode)}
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
      <ResourceImportAgent importer={importer} />
    </>
  )
}

export { ResourceImport }
export type { ResourceImportProps }

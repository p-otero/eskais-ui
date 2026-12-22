"use client"

import { DecisionKind, type AnyResource } from "@eskais/app-sdk"
import { fileSizeText, RefusalSubject, refuseUnknown } from "@eskais/app-sdk/blocks"
import { dataLabelsOf, uploadLabelsOf } from "@eskais/app-sdk"
import { UploadLabel } from "@eskais/app-sdk/files"
import { JobState } from "@eskais/app-sdk/live"
import { type Upload, type UploadedFile, type UploadItem, type UploadTracker } from "@eskais/app-sdk/files"
import { useDataLayer, useLabels } from "@eskais/app-sdk/react"
import { useUpload } from "@eskais/app-sdk/files/react"
import { createParts } from "@ui-sdk/react/primitive"
import { RotateCcwIcon, UploadIcon, XIcon } from "lucide-react"
import { useRef, useState } from "react"

import { AttachmentThumb } from "@/components/ui/attachment-thumb"
import { Button } from "@/components/ui/button"
import { FileInput, FileInputDropzone, FileInputTrigger } from "@/components/ui/file-input"
import { Progress, ProgressIndicator, ProgressLabel, ProgressTrack, ProgressValue } from "@/components/ui/progress"
import { resourceUpload, type ResourceUploadHandle } from "@/components/ui/resource-upload-primitive"
import { useUploadBusy } from "@/components/ui/use-upload-busy"
import { cn } from "@/lib/utils"

const { Root: UploadRoot } = createParts(resourceUpload, { root: "div" })

const noFiles: File[] = []

const shortType = /^(?:\.|[a-z]+\/)([a-z0-9]{2,5})$/iu

function acceptedNames(accept: readonly string[], images: string) {
  const names = accept.flatMap((type) =>
    type === "image/*"
      ? [images]
      : (shortType
          .exec(type)
          ?.slice(1)
          .map((name) => name.toUpperCase()) ?? []),
  )
  return [...new Set(names)]
}

type ResourceUploadProps<Ref> = {
  upload: Upload<Ref>
  /** The stored reference, or the references when it holds more than one; without it the field holds its own. */
  value?: unknown
  /** The reference it starts with when the field holds its own value. */
  defaultValue?: Ref | readonly Ref[]
  onValueChange?: (value: Ref | Ref[] | undefined) => void
  /** Sends each stored reference with a `<form>` under this name. */
  name?: string
  /** Names the group of files, for people and agents: the field's label. */
  label: string
  disabled?: boolean
  /** Holds a list of references; the upload's `maxFiles` decides by default. */
  multiple?: boolean
  image?: boolean
  /** Given to the transport with each file: the id of the record it belongs to (`PUT /api/products/7/image`). */
  target?: unknown
  /** This field's own words over the upload's `labels` and the catalog's: "Choose an image", "Remove image". */
  labels?: Partial<ResourceUploadLabels>
  /**
   * The resource whose catalog words the field (`resources.<key>.dropFile`, `resources.<key>.upload.remove`); the
   * upload's `resource` by default.
   */
  resource?: AnyResource
  /** A stored file's text alternative, like the record's name; the upload's `alt`, then the file's name, by default. */
  alt?: string | ((file: UploadedFile) => string)
  /** `true` while a file waits or is being sent: a form holds its submit until then. */
  onPendingChange?: (busy: boolean) => void
  /**
   * The files this form sent that no save kept yet (`createUploadTracker`, which `ResourceForm` gives): a file it sent
   * and the person removes or replaces is deleted through the transport's `remove`. Without it nothing is deleted.
   */
  tracker?: UploadTracker
  className?: string
}

type ResourceUploadLabels = {
  /** Beside the picker, in the drop zone. */
  drop: string
  /** The picker's button. */
  browse: string
  /** A file's remove button, stored or failed. */
  remove: (name: string) => string
  /** A failed file's retry button. */
  retry: (name: string) => string
  /** The cancel button of a file being sent. */
  cancel: (name: string) => string
}

function storedOf<Ref>(value: unknown, multiple: boolean): Ref[] {
  if (value === undefined || value === null || value === "") return []
  const list: unknown[] = multiple ? (Array.isArray(value) ? value : []) : [value]
  return list.filter((entry): entry is Ref => entry !== undefined && entry !== null)
}

/**
 * A file field that sends each file as it's chosen, through a `defineUpload`: the drop zone and picker, each file's
 * progress with Cancel, Retry and Remove, and the stored files. The value is the stored reference (a list with
 * `multiple`), never the bytes; with the upload's `resource`, the record the server answered with, also written into
 * that resource's cache. Agents use "<label> uploads": `cancel`, `retry` and `remove` by a file's id or name.
 */
function ResourceUpload<Ref>(props: ResourceUploadProps<Ref>) {
  const [own, setOwn] = useState<unknown>(props.defaultValue)
  const value = props.value === undefined ? own : props.value
  return (
    <ResourceUploadField
      {...props}
      value={value}
      onValueChange={(next) => {
        setOwn(next)
        props.onValueChange?.(next)
      }}
    />
  )
}

function formValueOf(ref: unknown) {
  return typeof ref === "string" || typeof ref === "number" ? String(ref) : JSON.stringify(ref)
}

function ResourceUploadField<Ref>({
  upload,
  value,
  onValueChange,
  name: formName,
  label,
  disabled = false,
  multiple: multipleProp,
  image = false,
  target,
  labels: ownLabels,
  resource,
  alt,
  onPendingChange,
  tracker,
  className,
}: Omit<ResourceUploadProps<Ref>, "defaultValue" | "onValueChange"> & {
  onValueChange: (value: Ref | Ref[] | undefined) => void
}) {
  const multiple = multipleProp ?? upload.multiple
  const { localeCode, session, locale } = useDataLayer()
  const owner = resource ?? upload.options.resource?.()
  const labels = useLabels(dataLabelsOf, owner)
  const text = useLabels(uploadLabelsOf, owner)
  const own = (word: UploadLabel, name = "") => upload.labelOf(word, { name, locale })
  const words: ResourceUploadLabels = {
    drop: ownLabels?.drop ?? own(UploadLabel.drop) ?? labels.dropFile,
    browse: ownLabels?.browse ?? own(UploadLabel.browse) ?? labels.browseFiles,
    remove: (name) => ownLabels?.remove?.(name) ?? own(UploadLabel.remove, name) ?? text.remove(name),
    retry: (name) => ownLabels?.retry?.(name) ?? own(UploadLabel.retry, name) ?? text.retry(name),
    cancel: (name) => ownLabels?.cancel?.(name) ?? own(UploadLabel.cancel, name) ?? text.cancel(name),
  }
  const limits = [
    ...acceptedNames(upload.accept, labels.imageFiles),
    ...(upload.options.maxSize === undefined
      ? []
      : [labels.fileUpTo(fileSizeText(upload.options.maxSize, localeCode))]),
  ].join(", ")
  const altOf = (file: UploadedFile) =>
    typeof alt === "string" ? alt : (alt?.(file) ?? upload.altOf(file, { locale }) ?? file.name)
  const stored = storedOf<Ref>(value, multiple)
  const committed = useRef<{ from: unknown; next: Ref[] } | undefined>(undefined)
  const current = () => {
    const last = committed.current
    return last !== undefined && last.from === value ? last.next : stored
  }
  const commit = (next: Ref[]) => {
    for (const ref of current()) if (!next.includes(ref)) tracker?.drop(ref)
    committed.current = { from: value, next }
    onValueChange(multiple ? next : next.at(-1))
  }
  const state = useUpload(upload, {
    existing: multiple ? stored.length : 0,
    ...(target === undefined ? {} : { target }),
    onSuccess: (item) => {
      if (item.ref === undefined) return
      tracker?.created(upload, item.ref, { session })
      commit(multiple ? [...current(), item.ref] : [item.ref])
      state.remove(item.id)
    },
  })
  useUploadBusy(state.isPending, onPendingChange)
  const pending = state.items
  const files = stored.map((ref, index) => ({ id: `stored-${String(index)}`, ref, file: upload.describe(ref) }))

  const noFile = (key: string) => refuseUnknown(RefusalSubject.file, key, locale).reason
  const find = (key: string) => pending.find((item) => item.id === key || item.name === key)
  const handle: ResourceUploadHandle = {
    refusal: labels.refusal,
    entries: () => [
      ...pending.map((item) => ({ value: item.id, label: `${item.name} (${item.status})` })),
      ...files.map((entry) => ({ value: entry.id, label: `${entry.file.name} (${JobState.done})` })),
    ],
    cancel(key) {
      const item = find(key)
      if (!item) return noFile(key)
      const answer = state.cancel(item.id)
      return answer.kind === DecisionKind.allowed ? true : answer.reason
    },
    retry(key) {
      const item = find(key)
      if (!item) return noFile(key)
      const answer = state.retry(item.id)
      return answer.kind === DecisionKind.allowed ? true : answer.reason
    },
    remove(key) {
      if (disabled) return labels.refusals.fieldReadOnly
      const item = find(key)
      if (item) {
        const answer = state.remove(item.id)
        return answer.kind === DecisionKind.allowed ? true : answer.reason
      }
      const kept = files.find((entry) => entry.id === key || entry.file.name === key)
      if (!kept) return noFile(key)
      commit(current().filter((_ref, index) => `stored-${String(index)}` !== kept.id))
      return true
    },
  }

  const status = (item: UploadItem<Ref>) => {
    if (item.status === JobState.queued) return text.waiting
    if (item.status === JobState.cancelled) return text.cancelled
    return item.message
  }

  return (
    <UploadRoot
      handle={handle}
      aria-label={text.tool(label)}
      className={cn("flex w-full min-w-0 flex-col gap-items", className)}
    >
      {formName === undefined
        ? null
        : stored.map((ref) => <input key={formValueOf(ref)} type="hidden" name={formName} value={formValueOf(ref)} />)}
      {files.length > 0 ? (
        <ul data-slot="resource-upload-files" className="flex flex-wrap gap-items">
          {files.map((entry) => (
            <li key={entry.id} className="relative flex">
              <AttachmentThumb
                size="sm"
                locale={localeCode}
                attachment={{
                  id: entry.id,
                  name: entry.file.name,
                  kind: image || entry.file.type?.startsWith("image/") === true ? "image" : "file",
                  src: entry.file.url ?? "",
                  alt: altOf(entry.file),
                  ...(entry.file.url === undefined ? {} : { href: entry.file.url }),
                  ...(entry.file.size === undefined ? {} : { size: entry.file.size }),
                  ...(entry.file.type === undefined ? {} : { mimeType: entry.file.type }),
                }}
              />
              {disabled ? null : (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={words.remove(entry.file.name)}
                  onClick={() => handle.remove(entry.id)}
                >
                  <XIcon />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {pending.length > 0 ? (
        <ul data-slot="resource-upload-queue" className="flex flex-col gap-items">
          {pending.map((item) => {
            const failed = item.status === JobState.failed || item.status === JobState.cancelled
            return (
              <li
                key={item.id}
                data-state={item.status}
                className="flex items-center gap-items rounded-control border px-inset-item py-inset-item"
              >
                <Progress
                  value={item.status === JobState.queued ? null : Math.round(item.progress * 100)}
                  tone={item.status === JobState.failed ? "destructive" : undefined}
                  className="min-w-0 flex-1"
                >
                  <span className="flex items-center gap-inline text-body-sm">
                    <ProgressLabel className="min-w-0 flex-1 truncate">
                      {item.status === JobState.running ? text.uploading(item.name) : item.name}
                    </ProgressLabel>
                    {item.status === JobState.running ? <ProgressValue /> : null}
                  </span>
                  <ProgressTrack>
                    <ProgressIndicator />
                  </ProgressTrack>
                  {status(item) === undefined ? null : (
                    <span
                      className={cn(
                        "text-caption",
                        item.status === JobState.failed ? "text-destructive" : "text-muted-foreground",
                      )}
                    >
                      {status(item)}
                    </span>
                  )}
                </Progress>
                {failed ? (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={words.retry(item.name)}
                      disabled={disabled}
                      onClick={() => handle.retry(item.id)}
                    >
                      <RotateCcwIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={words.remove(item.name)}
                      disabled={disabled}
                      onClick={() => handle.remove(item.id)}
                    >
                      <XIcon />
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={words.cancel(item.name)}
                    onClick={() => handle.cancel(item.id)}
                  >
                    <XIcon />
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      ) : null}
      <FileInput
        multiple={multiple}
        accept={[...upload.accept]}
        disabled={disabled}
        value={noFiles}
        announcement={() => null}
        onValueChange={(_value, details) => state.add(details.added)}
        onReject={(rejected) => state.add(rejected.map((entry) => entry.file))}
      >
        <FileInputDropzone className="w-full" data-invalid={state.rejected.length > 0 ? "" : undefined}>
          <UploadIcon aria-hidden className="size-5" />
          <span className="flex flex-col">
            <span className="text-body font-medium text-foreground">{words.drop}</span>
            {limits === "" ? null : <span data-slot="resource-upload-limits">{limits}</span>}
          </span>
          <FileInputTrigger>{words.browse}</FileInputTrigger>
        </FileInputDropzone>
      </FileInput>
      <output
        data-slot="resource-upload-rejections"
        className="flex flex-col gap-inline rounded-control border border-destructive-border bg-destructive-soft px-inset-item py-inset-item text-body-sm text-destructive-soft-foreground empty:hidden"
      >
        {state.rejected.map((issue) => (
          <span key={`${issue.file}-${issue.code}`}>{issue.message}</span>
        ))}
      </output>
    </UploadRoot>
  )
}

export { ResourceUpload }
export type { ResourceUploadLabels, ResourceUploadProps }

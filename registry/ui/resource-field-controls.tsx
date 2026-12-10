"use client"

import {
  createUploadTracker,
  FieldKind,
  JsonType,
  type AnyResource,
  type DataLabels,
  type ResolvedField,
  type UploadTracker,
} from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { createContext, use, useMemo, useState, type ReactNode } from "react"

import { Checkbox, CheckboxGroup, CheckboxIndicator } from "@/components/ui/checkbox"
import { ColorPicker } from "@/components/ui/color-picker"
import { DateTimePicker, TimeInput } from "@/components/ui/date-time-picker"
import { DurationInput } from "@/components/ui/duration-input"
import { FileUpload } from "@/components/ui/file-input"
import { useFormWatch, type FormControlAdapter, type FormFieldState } from "@/components/ui/form"
import { Label } from "@/components/ui/label"
import { durationText } from "@/components/ui/resource-cell"
import { ResourceUpload } from "@/components/ui/resource-upload"
import { useFieldOptions } from "@/components/ui/use-field-options"
import { useUploadDiscard } from "@/components/ui/use-upload-discard"
import { isStringArray } from "@/lib/narrow"

const pad = (part: number) => String(part).padStart(2, "0")

/** An ISO instant (`2026-11-02T13:30:00Z`) as the picker's local `2026-11-02T14:30`. */
function localOf(value: unknown): string | null {
  if (typeof value !== "string" || value === "") return null
  if (!/[zZ]|[+-]\d{2}:?\d{2}$/u.test(value)) return value.slice(0, 16)
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** The picker's local value back as an ISO instant, what `z.iso.datetime()` takes. */
function instantOf(local: string | null): string | undefined {
  if (local === null) return undefined
  const date = new Date(local)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

function secondsOf(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  const text = durationText(value)
  if (text === undefined) return null
  return text.split(":").reduce((total, part) => total * 60 + Number(part), 0)
}

/** Seconds as an ISO 8601 duration, `PT1H30M`. */
function isoDurationOf(seconds: number) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  const parts = `${hours > 0 ? `${String(hours)}H` : ""}${minutes > 0 ? `${String(minutes)}M` : ""}${rest > 0 || seconds === 0 ? `${String(rest)}S` : ""}`
  return `PT${parts}`
}

function filesOf(value: unknown): File[] {
  if (typeof File === "undefined") return []
  if (value instanceof File) return [value]
  return Array.isArray(value) ? value.filter((entry): entry is File => entry instanceof File) : []
}

type ControlProps<T> = { field: ResolvedField<T>; state: FormFieldState; readOnly: boolean }

const asOption = (value: unknown) => (typeof value === "number" ? String(value) : value)
const asNumber = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : value

const isNumeric = (type: JsonType | undefined) => type === JsonType.number || type === JsonType.integer

/** A choice over numbers in the schema: its control holds the options' strings, the form the numbers. */
const choosesNumbers = <T,>(field: ResolvedField<T>) =>
  field.multiple
    ? (field.kind === FieldKind.select || field.kind === FieldKind.checkbox) && isNumeric(field.itemType)
    : (field.kind === FieldKind.select || field.kind === FieldKind.radio) && isNumeric(field.valueType)

const numberChoice: FormControlAdapter = {
  value: "value",
  change: "onValueChange",
  toControl: (value) => (Array.isArray(value) ? value.map(asOption) : asOption(value)),
  fromControl: (value) => (Array.isArray(value) ? value.map(asNumber) : asNumber(value)),
}

type ResourceFormUploads = {
  /** Given to each upload field's transport: the id of the record being edited. */
  target?: unknown
  /** A field's uploads started or settled, by the field's key. */
  onBusyChange?: (field: string, busy: boolean) => void
  /** The files the form sent that no save kept yet. */
  tracker?: UploadTracker
  /** The form's resource, whose catalog words its upload fields. */
  resource?: AnyResource
}

/** What a resource form tells its upload fields, and hears back from them. */
const ResourceFormUploadsContext = createContext<ResourceFormUploads>({})

/**
 * The context for a form's upload fields, the props that hold its submit while any of them is sending, and the
 * tracker the form commits on save. `discardOnClose` removes unsaved files when the form closes.
 */
function useResourceFormUploads(
  target: unknown,
  reason: string,
  { discardOnClose = false, resource }: { discardOnClose?: boolean; resource?: AnyResource } = {},
) {
  const [uploading, setUploading] = useState<ReadonlySet<string>>(() => new Set())
  const [tracker] = useState(createUploadTracker)
  useUploadDiscard(tracker, discardOnClose)
  const uploads = useMemo<ResourceFormUploads>(
    () => ({
      target,
      tracker,
      ...(resource === undefined ? {} : { resource }),
      onBusyChange: (key, busy) => {
        setUploading((current) => {
          if (current.has(key) === busy) return current
          const next = new Set(current)
          if (busy) next.add(key)
          else next.delete(key)
          return next
        })
      },
    }),
    [target, tracker, resource],
  )
  const held = uploading.size > 0 ? { submitDisabled: true, submitDisabledReason: reason } : {}
  return { uploads, held, tracker }
}

function DateTimeControl<T>({ field, state, readOnly }: ControlProps<T>) {
  const { labels } = useDataLayer()
  return (
    <DateTimePicker
      value={localOf(state.value)}
      onValueChange={(next) => {
        state.onChange(instantOf(next))
      }}
      labels={dateLabels(labels)}
      disabled={readOnly || state.disabled}
      name={field.key}
    />
  )
}

function DurationControl<T>({ field, state, readOnly }: ControlProps<T>) {
  const { labels } = useDataLayer()
  const asText = field.valueType === JsonType.string || typeof state.value === "string"
  return (
    <DurationInput
      value={secondsOf(state.value)}
      onValueChange={(seconds) => {
        state.onChange(seconds === null ? undefined : asText ? isoDurationOf(seconds) : seconds)
      }}
      disabled={readOnly || state.disabled}
      onBlur={state.onBlur}
      text={{ invalid: labels.invalidDuration }}
    />
  )
}

function ColorControl<T>({ state, readOnly }: ControlProps<T>) {
  const { labels } = useDataLayer()
  return (
    <ColorPicker
      value={typeof state.value === "string" && state.value !== "" ? state.value : undefined}
      onValueChange={(next) => {
        state.onChange(next)
      }}
      disabled={readOnly || state.disabled}
      labels={{ value: labels.controls.colorValue }}
    />
  )
}

function ChoicesControl<T>({ field, state, readOnly }: ControlProps<T>) {
  const { options } = useFieldOptions(field.options)
  const chosen = Array.isArray(state.value) ? state.value.map(asOption) : []
  const numeric = choosesNumbers(field)
  return (
    <CheckboxGroup
      value={isStringArray(chosen) ? chosen : []}
      onValueChange={(next) => {
        state.onChange(numeric ? next.map(asNumber) : next)
      }}
      disabled={readOnly || state.disabled}
      className="flex flex-wrap gap-items"
    >
      {options.map((option) => (
        <Label key={option.value} className="pointer-coarse:min-h-(--control-height-touch)">
          <Checkbox value={option.value}>
            <CheckboxIndicator />
          </Checkbox>
          {option.label}
        </Label>
      ))}
    </CheckboxGroup>
  )
}

function WatchedAlt({ name, children }: { name: string; children: (alt: string | undefined) => ReactNode }) {
  const value: unknown = useFormWatch(name)
  return children(typeof value === "string" && value.trim() !== "" ? value : undefined)
}

function FileControl<T>({ field, state, readOnly }: ControlProps<T>) {
  const { labels, localeCode: locale } = useDataLayer()
  const uploads = use(ResourceFormUploadsContext)
  const image = field.kind === FieldKind.image
  if (field.upload) {
    const upload = field.upload
    const control = (alt: string | undefined) => (
      <ResourceUpload
        upload={upload}
        value={state.value}
        onValueChange={(next) => {
          state.onChange(next)
        }}
        label={field.label}
        disabled={readOnly || state.disabled}
        multiple={field.multiple}
        image={image}
        target={uploads.target}
        {...(uploads.tracker === undefined ? {} : { tracker: uploads.tracker })}
        {...(uploads.resource === undefined ? {} : { resource: uploads.resource })}
        {...(alt === undefined ? {} : { alt })}
        onBusyChange={(busy) => uploads.onBusyChange?.(field.key, busy)}
      />
    )
    return field.altField === undefined ? control(undefined) : <WatchedAlt name={field.altField}>{control}</WatchedAlt>
  }
  const files = filesOf(state.value)
  const stored = files.length === 0 && typeof state.value === "string" && state.value !== "" ? state.value : undefined
  return (
    <div data-slot="resource-file-field" className="flex flex-col gap-items">
      {stored === undefined ? null : image ? (
        <img src={stored} alt="" width={64} height={64} className="size-16 rounded-control border object-cover" />
      ) : (
        <span className="truncate text-body-sm text-muted-foreground">{stored}</span>
      )}
      <FileUpload
        title={labels.dropFile}
        browseLabel={labels.browseFiles}
        multiple={field.multiple}
        accept={image ? ["image/*"] : undefined}
        disabled={readOnly || state.disabled}
        value={files}
        onValueChange={(next) => {
          state.onChange(field.multiple ? next : (next[0] ?? undefined))
        }}
        locale={locale}
        labels={{
          list: labels.controls.files.list,
          remove: labels.controls.files.remove,
          rejected: (rejection) => labels.controls.files.rejected(rejection.file.name),
        }}
      />
    </div>
  )
}

function kindControl<T>(
  field: ResolvedField<T>,
  readOnly: boolean,
): ((state: FormFieldState) => ReactNode) | undefined {
  switch (field.kind) {
    case FieldKind.datetime:
      return (state) => <DateTimeControl field={field} state={state} readOnly={readOnly} />
    case FieldKind.duration:
      return (state) => <DurationControl field={field} state={state} readOnly={readOnly} />
    case FieldKind.color:
      return (state) => <ColorControl field={field} state={state} readOnly={readOnly} />
    case FieldKind.checkbox:
      return field.multiple ? (state) => <ChoicesControl field={field} state={state} readOnly={readOnly} /> : undefined
    case FieldKind.file:
    case FieldKind.image:
      return (state) => <FileControl field={field} state={state} readOnly={readOnly} />
    default:
      return undefined
  }
}

function timeControl(readOnly: boolean) {
  return <TimeInput readOnly={readOnly} />
}

function dateLabels(labels: DataLabels) {
  const { date, time } = labels.controls
  return {
    clear: date.clear,
    previousMonth: date.previousMonth,
    nextMonth: date.nextMonth,
    start: date.start,
    end: date.end,
    time,
  }
}

export {
  choosesNumbers,
  dateLabels,
  instantOf,
  isoDurationOf,
  kindControl,
  localOf,
  numberChoice,
  ResourceFormUploadsContext,
  timeControl,
  useResourceFormUploads,
}
export type { ResourceFormUploads }

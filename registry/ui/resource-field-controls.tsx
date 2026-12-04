"use client"

import { FieldKind, JsonType, type DataLabels, type ResolvedField } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import type { ReactNode } from "react"

import { ColorPicker } from "@/components/ui/color-picker"
import { DateTimePicker, TimeInput } from "@/components/ui/date-time-picker"
import { DurationInput } from "@/components/ui/duration-input"
import { FileUpload } from "@/components/ui/file-input"
import type { FormFieldState } from "@/components/ui/form"
import { durationText } from "@/components/ui/resource-cell"
import { ResourceUpload } from "@/components/ui/resource-upload"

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

function DateTimeControl<T>({ field, state, readOnly }: ControlProps<T>) {
  const { labels } = useDataLayer()
  return (
    <DateTimePicker
      value={localOf(state.value)}
      onValueChange={(next) => state.onChange(instantOf(next))}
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
      onValueChange={(seconds) =>
        state.onChange(seconds === null ? undefined : asText ? isoDurationOf(seconds) : seconds)
      }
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
      onValueChange={(next) => state.onChange(next)}
      disabled={readOnly || state.disabled}
      labels={{ value: labels.controls.colorValue }}
    />
  )
}

function FileControl<T>({ field, state, readOnly }: ControlProps<T>) {
  const { labels, locale } = useDataLayer()
  const image = field.kind === FieldKind.image
  if (field.upload)
    return (
      <ResourceUpload
        upload={field.upload}
        value={state.value}
        onValueChange={(next) => state.onChange(next)}
        label={field.label}
        disabled={readOnly || state.disabled}
        multiple={field.multiple}
        image={image}
      />
    )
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
        onValueChange={(next) => state.onChange(field.multiple ? next : (next[0] ?? undefined))}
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

/** The date and date-time pickers' text, from the dictionary. */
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

export { dateLabels, instantOf, isoDurationOf, kindControl, localOf, timeControl }

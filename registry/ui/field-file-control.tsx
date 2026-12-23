"use client"

import { dataLabelsOf, FieldKind } from "@eskais/app-sdk"
import { useDataLayer, useLabels } from "@eskais/app-sdk/react"
import { use, type ReactNode } from "react"

import type { FieldControlProps } from "@/components/ui/field-parts"
import { FileUpload } from "@/components/ui/file-input"
import { useFormWatch } from "@/components/ui/form"
import { ResourceFormUploadsContext } from "@/components/ui/resource-form-uploads"
import { ResourceUpload } from "@/components/ui/resource-upload"

export const wide = true

function filesOf(value: unknown): File[] {
  if (typeof File === "undefined") return []
  if (value instanceof File) return [value]
  return Array.isArray(value) ? value.filter((entry): entry is File => entry instanceof File) : []
}

function WatchedAlt({ name, children }: { name: string; children: (alt: string | undefined) => ReactNode }) {
  const value: unknown = useFormWatch(name)
  return children(typeof value === "string" && value.trim() !== "" ? value : undefined)
}

function StoredFile({ reference, image }: { reference: string; image: boolean }) {
  return image ? (
    <img src={reference} alt="" width={64} height={64} className="size-16 rounded-control border object-cover" />
  ) : (
    <span className="truncate text-body-sm text-muted-foreground">{reference}</span>
  )
}

/** A file or an image, or several: sent as it's chosen through the field's `upload`, or with the form without one. */
export default function FileControl({ value, onChange, disabled, readOnly, field }: FieldControlProps) {
  const { localeCode: locale } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const uploads = use(ResourceFormUploadsContext)
  const image = field.kind === FieldKind.image
  const { upload } = field
  if (upload) {
    const control = (alt: string | undefined) => (
      <ResourceUpload
        upload={upload}
        value={value}
        onValueChange={onChange}
        label={field.label}
        disabled={disabled || readOnly}
        multiple={field.multiple}
        image={image}
        target={uploads.target}
        {...(uploads.tracker === undefined ? {} : { tracker: uploads.tracker })}
        {...(uploads.resource === undefined ? {} : { resource: uploads.resource })}
        {...(alt === undefined ? {} : { alt })}
        onPendingChange={(busy) => uploads.onPendingChange?.(field.key, busy)}
      />
    )
    return field.altField === undefined ? control(undefined) : <WatchedAlt name={field.altField}>{control}</WatchedAlt>
  }
  const files = filesOf(value)
  const stored = files.length === 0 && typeof value === "string" && value !== "" ? value : undefined
  return (
    <div data-slot="resource-file-field" className="flex flex-col gap-items">
      {stored === undefined ? null : <StoredFile reference={stored} image={image} />}
      <FileUpload
        title={labels.dropFile}
        labels={{
          browse: labels.browseFiles,
          list: labels.controls.files.list,
          remove: labels.controls.files.remove,
          rejected: (rejection) => labels.controls.files.rejected(rejection.file.name),
        }}
        multiple={field.multiple}
        accept={image ? ["image/*"] : undefined}
        disabled={disabled || readOnly}
        value={files}
        onValueChange={(next) => {
          onChange(field.multiple ? next : (next[0] ?? undefined))
        }}
        locale={locale}
      />
    </div>
  )
}

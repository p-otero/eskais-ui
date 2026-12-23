"use client"

import { FieldKind } from "@eskais/app-sdk"

import { ControlLayout, type ControlField, type FieldControlProps } from "@/components/ui/field-parts"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"

const severalLines: ReadonlySet<FieldKind> = new Set([FieldKind.textarea, FieldKind.markdown])

const typeOf: Partial<Record<FieldKind, { type: string; autoComplete?: string }>> = {
  [FieldKind.email]: { type: "email", autoComplete: "email" },
  [FieldKind.password]: { type: "password" },
}

export const layout = ControlLayout.text
export const wide = (field: ControlField) => severalLines.has(field.kind)

/** A line of text, several, an email or a password, as the field's `format` says. */
export default function TextControl({
  value,
  onChange,
  onBlur,
  name,
  required,
  disabled,
  readOnly,
  field,
  inLine,
}: FieldControlProps<string>) {
  const shared = {
    value: value ?? "",
    onValueChange: onChange,
    onBlur,
    name,
    required,
    disabled,
    readOnly,
    placeholder: field.placeholder,
  }
  return severalLines.has(field.kind) && !inLine ? (
    <Textarea {...shared} />
  ) : (
    <Input {...typeOf[field.kind]} {...shared} />
  )
}

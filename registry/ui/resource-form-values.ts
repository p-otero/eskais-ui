import {
  FieldKind,
  resolveText,
  type FieldDef,
  type Locale,
  type ResolvedField,
  type StandardSchema,
} from "@eskais/app-sdk"

import { isRecord } from "@/lib/narrow"

type Values = Record<string, unknown>

function emptyValue<T>(field: ResolvedField<T>): unknown {
  switch (field.kind) {
    case FieldKind.switch:
    case FieldKind.checkbox:
      return false
    case FieldKind.tags:
    case FieldKind.rows:
      return []
    case FieldKind.object:
      return undefined
    case FieldKind.number:
    case FieldKind.currency:
    case FieldKind.resource:
    case FieldKind.select:
    case FieldKind.radio:
    case FieldKind.date:
      return field.multiple ? [] : null
    default:
      return ""
  }
}

function pickFields<T>(
  all: readonly ResolvedField<T>[],
  chosen: readonly (string | FieldDef<T>)[] | undefined,
  i18n: Locale | undefined,
): readonly ResolvedField<T>[] {
  if (!chosen) return all
  return chosen.flatMap((entry) => {
    const key = typeof entry === "string" ? entry : entry.key
    const base = all.find((field) => field.key === key)
    if (!base) return []
    if (typeof entry === "string") return [base]
    return [
      {
        ...base,
        ...(entry.label === undefined ? {} : { label: resolveText(entry.label, i18n) }),
        ...(entry.description === undefined ? {} : { description: resolveText(entry.description, i18n) }),
        ...(entry.placeholder === undefined ? {} : { placeholder: resolveText(entry.placeholder, i18n) }),
        ...(entry.as === undefined ? {} : { kind: entry.as }),
      },
    ]
  })
}

const passThrough: StandardSchema<Values, Values> = {
  "~standard": { version: 1, vendor: "resource-form", validate: (value) => ({ value: isRecord(value) ? value : {} }) },
}

const isBlank = (value: unknown) =>
  isRecord(value) && Object.values(value).every((entry) => entry === undefined || entry === null || entry === "")

function withoutBlankObjects(
  schema: StandardSchema<Values, Values>,
  keys: readonly string[],
): StandardSchema<Values, Values> {
  if (keys.length === 0) return schema
  const strip = (value: unknown) =>
    isRecord(value)
      ? Object.fromEntries(Object.entries(value).filter(([key, entry]) => !(keys.includes(key) && isBlank(entry))))
      : value
  return {
    "~standard": {
      version: 1,
      vendor: "resource-form",
      validate: (value) => schema["~standard"].validate(strip(value)),
    },
  }
}

export { emptyValue, isBlank, passThrough, pickFields, withoutBlankObjects }
export type { Values }

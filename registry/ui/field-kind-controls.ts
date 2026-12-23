import { FieldKind, type ResolvedField } from "@eskais/app-sdk"

import { lazyControl } from "@/components/ui/field-parts"

const text = lazyControl<string>(() => import("@/components/ui/field-text-control"))
const choice = lazyControl(() => import("@/components/ui/field-choice-control"))
const flag = lazyControl<boolean>(() => import("@/components/ui/field-flag-control"))
const file = lazyControl(() => import("@/components/ui/field-file-control"))

const controls: Partial<Record<FieldKind, unknown>> = {
  [FieldKind.text]: text,
  [FieldKind.textarea]: text,
  [FieldKind.email]: text,
  [FieldKind.password]: text,
  [FieldKind.markdown]: text,
  [FieldKind.number]: lazyControl<number>(() => import("@/components/ui/field-number-control")),
  [FieldKind.currency]: lazyControl<number>(() => import("@/components/ui/field-money-control")),
  [FieldKind.date]: lazyControl<string>(() => import("@/components/ui/field-date-control")),
  [FieldKind.datetime]: lazyControl<string>(() => import("@/components/ui/field-datetime-control")),
  [FieldKind.time]: lazyControl<string>(() => import("@/components/ui/field-time-control")),
  [FieldKind.duration]: lazyControl<string | number>(() => import("@/components/ui/field-duration-control")),
  [FieldKind.color]: lazyControl<string>(() => import("@/components/ui/field-color-control")),
  [FieldKind.tags]: lazyControl<readonly string[]>(() => import("@/components/ui/field-tags-control")),
  [FieldKind.select]: choice,
  [FieldKind.radio]: choice,
  [FieldKind.checkbox]: choice,
  [FieldKind.switch]: flag,
  [FieldKind.file]: file,
  [FieldKind.image]: file,
  [FieldKind.resource]: lazyControl(() => import("@/components/ui/field-relation-control")),
  [FieldKind.recurrence]: lazyControl(() => import("@/components/ui/field-recurrence-control")),
}

const controlOfKind = ({ kind, multiple }: Pick<ResolvedField<unknown>, "kind" | "multiple">) =>
  kind === FieldKind.checkbox && !multiple ? flag : controls[kind]

/**
 * The fields of a form, each with a control: App SDK's own settings (appearance, notifications) come from no field
 * function, so a field's kind says which.
 */
function withKindControls<T>(fields: readonly ResolvedField<T>[]): ResolvedField<T>[] {
  return fields.map((field) =>
    field.ui === undefined ? { ...field, ui: { cell: undefined, control: controlOfKind(field), "~kit": true } } : field,
  )
}

export { withKindControls }

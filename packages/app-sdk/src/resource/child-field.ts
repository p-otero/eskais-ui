import { ColumnKind, FieldKind } from "../core/constants.ts"
import { isFunction } from "../core/guards.ts"
import type { EmbeddedColumn } from "./relations.ts"
import { optionsOfDefs, optionsOfValues } from "./resource-options.ts"
import { resolveMoney } from "../money/amount.ts"
import { fieldHidden, fieldReadOnly, kindOfValues, moneyKind } from "./resource-schema.ts"
import type { ResourceTexts } from "./resource-texts.ts"
import type { FieldDef, ResolvedField } from "./resource-types.ts"

type Child = ResolvedField<Record<string, unknown>>

type ChildSource = {
  /** As its own schema or resource gives it. */
  child: Child
  /** What the app declares for it in the relation field's `fields`. */
  declared: FieldDef<Record<string, unknown>> | undefined
  column?: EmbeddedColumn | undefined
  /** Its key in the catalog: `lines.status`. */
  path: string
  texts: ResourceTexts
}

function childOptions({ child, declared, column, path, texts }: ChildSource): Child["options"] {
  if (isFunction(declared?.options)) return declared.options
  if (declared?.options) return optionsOfDefs(declared.options, texts)
  const labels = declared?.valueLabels ?? column?.valueLabels
  const values = declared?.values ?? column?.values
  if (values) return optionsOfValues(values, path, labels, texts)
  if (child.options === undefined || isFunction(child.options)) return child.options
  const labelOf = texts.valueLabel(path, labels)
  return child.options.map((option) => ({ value: option.value, label: labelOf(option.value) ?? option.label }))
}

function childKind({ child, declared, column }: ChildSource): FieldKind {
  if (declared?.as !== undefined) return declared.as
  if (column?.as === ColumnKind.currency) return FieldKind.currency
  const money = moneyKind([declared, column])
  if (money) return money
  if (declared?.resource) return FieldKind.resource
  if (declared?.upload) return FieldKind.file
  const values = declared?.values ?? column?.values
  return values ? kindOfValues(values) : child.kind
}

function childReadOnly(child: Child, readOnly: FieldDef<Record<string, unknown>>["readOnly"]): Child["readOnly"] {
  if (readOnly === undefined) return child.readOnly
  const own = fieldReadOnly(readOnly)
  return (row, context) => own(row, context) || child.readOnly(row, context)
}

/**
 * A relation field's child as its form shows it: what the app declares for it, then the catalog's words under
 * `<field>.<child>`, then its own schema or resource.
 */
export function childField(source: ChildSource): Child {
  const { child, declared, column, path, texts } = source
  const { currency: _currency, minorUnits: _minorUnits, options: _options, ...rest } = child
  const kind = childKind(source)
  const options = childOptions(source)
  const description = texts.text(declared?.description) ?? texts.own(`descriptions.${path}`) ?? child.description
  const placeholder = texts.text(declared?.placeholder) ?? child.placeholder
  const money = resolveMoney([declared, column, child], texts.locale?.currency)
  return {
    ...rest,
    label: texts.text(declared?.label) ?? texts.field(path) ?? child.label,
    kind,
    multiple: declared?.multiple ?? child.multiple,
    readOnly: childReadOnly(child, declared?.readOnly),
    hidden: declared?.hidden === undefined ? child.hidden : fieldHidden(declared.hidden),
    colSpan: declared?.colSpan ?? child.colSpan,
    ...(description === undefined ? {} : { description }),
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(options === undefined ? {} : { options }),
    ...(kind === FieldKind.currency || money.minorUnits === true ? money : {}),
    ...(declared?.resource ? { resource: declared.resource } : {}),
    ...(declared?.create === undefined ? {} : { create: declared.create }),
    ...(declared?.render ? { render: declared.render } : {}),
    ...(declared?.requires === undefined ? {} : { requires: declared.requires }),
    ...(declared?.upload ? { upload: declared.upload } : {}),
    ...(declared?.altField === undefined ? {} : { altField: declared.altField }),
  }
}

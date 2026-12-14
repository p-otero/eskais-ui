import { currencyDigits, FieldKind, JsonType, shownAmount, storedAmount, type ResolvedField } from "@eskais/app-sdk"
import { isValidElement, type ReactNode } from "react"

import type { FormControlAdapter, FormFieldState } from "@/components/ui/form"

const asOption = (value: unknown) => (typeof value === "number" ? String(value) : value)
const asNumber = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : value

const isNumeric = (type: JsonType | undefined) => type === JsonType.number || type === JsonType.integer

/** A choice over numbers in the schema: its control holds the options' strings, the form the numbers. */
const choosesNumbers = <T>(field: ResolvedField<T>) =>
  field.multiple
    ? (field.kind === FieldKind.select || field.kind === FieldKind.checkbox) && isNumeric(field.itemType)
    : (field.kind === FieldKind.select || field.kind === FieldKind.radio) && isNumeric(field.valueType)

const numberChoice: FormControlAdapter = {
  value: "value",
  change: "onValueChange",
  toControl: (value) => (Array.isArray(value) ? value.map(asOption) : asOption(value)),
  fromControl: (value) => (Array.isArray(value) ? value.map(asNumber) : asNumber(value)),
}

const amountIn = (currency: string | undefined): FormControlAdapter => ({
  value: "value",
  change: "onValueChange",
  toControl: (value) => shownAmount({ currency, minorUnits: true }, value),
  fromControl: (value) => storedAmount({ currency, minorUnits: true }, value),
})

/** How a field's control binds to the form, where it isn't by its value as it is. */
function bindingOf<T>(field: ResolvedField<T>, currency: string | undefined): { bind?: FormControlAdapter } {
  if (choosesNumbers(field)) return { bind: numberChoice }
  return field.minorUnits === true ? { bind: amountIn(currency) } : {}
}

/** What a field's own `render` draws, when it's something a form can show. */
function renderOwn<T>(field: ResolvedField<T>, state: FormFieldState): ReactNode {
  const own = field.render?.(state)
  return isValidElement(own) || typeof own === "string" ? own : null
}

type KeypadField = Pick<ResolvedField<never>, "valueType" | "minorUnits"> & {
  min?: number | undefined
  currency?: string | undefined
}

/**
 * Digits alone on a phone's keypad for whole numbers; not where one may be negative, which that keypad can't type, nor
 * for whole minor units, which people type with their decimals.
 */
const numberKeypad = ({ valueType, min = -1, minorUnits, currency }: KeypadField) =>
  valueType === JsonType.integer && min >= 0 && (minorUnits !== true || currencyDigits(currency) === 0)
    ? "numeric"
    : undefined

export { asNumber, asOption, bindingOf, choosesNumbers, numberChoice, numberKeypad, renderOwn }

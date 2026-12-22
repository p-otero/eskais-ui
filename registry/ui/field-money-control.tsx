"use client"

import { shownAmount, storedAmount } from "@eskais/app-sdk/blocks"
import { dataLabelsOf } from "@eskais/app-sdk"
import { useDataLayer, useLabels } from "@eskais/app-sdk/react"

import { NumberBox } from "@/components/ui/field-number-box"
import { ControlLayout, type FieldControlProps } from "@/components/ui/field-parts"

const asNumber = (value: unknown) => (typeof value === "number" ? value : null)

const currencyPart: Intl.NumberFormatPart["type"] = "currency"

function symbolOf(currency: string, locale: string) {
  const parts = new Intl.NumberFormat(locale, { style: "currency", currency }).formatToParts(1)
  const at = parts.findIndex((part) => part.type === currencyPart)
  return { text: parts[at]?.value ?? currency, beforeAmount: at < parts.findIndex((part) => part.type === "integer") }
}

export const layout = ControlLayout.text

/** Money, typed in its currency's units however the backend keeps it. Until that's known, the box says it isn't. */
export default function MoneyControl({ value, onChange, ...props }: FieldControlProps<number>) {
  const { localeCode } = useDataLayer()
  const { currencyUnknown } = useLabels(dataLabelsOf)
  const { field, currency, inLine } = props
  const amount = { currency, minorUnits: field.minorUnits === true }
  const unit = currency === undefined ? { text: currencyUnknown, beforeAmount: false } : symbolOf(currency, localeCode)
  return (
    <NumberBox
      {...props}
      value={asNumber(shownAmount(amount, value))}
      onChange={(next) => {
        onChange(asNumber(storedAmount(amount, next)))
      }}
      unit={inLine ? undefined : unit}
    />
  )
}

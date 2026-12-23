"use client"

import { JsonType } from "@eskais/app-sdk"
import { currencyDigits, numberStep, shownField } from "@eskais/app-sdk/blocks"

import type { FieldControlProps } from "@/components/ui/field-parts"
import { NumberInput, NumberInputControl, NumberInputGroup, NumberInputUnit } from "@/components/ui/number-input"
import { cn } from "@/lib/utils"

type NumberBoxProps = FieldControlProps<number> & {
  /** The currency's symbol, on the side its language writes it. */
  unit?: { text: string; beforeAmount: boolean } | undefined
}

// Spec: digits alone on a phone's keypad for whole numbers; not where one may be negative, which that keypad can't
// type, nor for whole minor units, which people type with their decimals.
function keypadOf({
  valueType,
  min = -1,
  minorUnits,
  currency,
}: Omit<ReturnType<typeof shownField>, "currency"> & {
  valueType?: JsonType
  currency?: string | undefined
}) {
  const wholeUnits = minorUnits !== true || currencyDigits(currency) === 0
  return valueType === JsonType.integer && min >= 0 && wholeUnits ? "numeric" : undefined
}

/** The box a number is typed in, with its limits as people read them. */
function NumberBox({
  value,
  onChange,
  onBlur,
  name,
  required,
  disabled,
  readOnly,
  field,
  currency,
  inLine,
  unit,
}: NumberBoxProps) {
  const shown = shownField({ ...field, currency })
  const unitBefore = unit?.beforeAmount === true
  return (
    <NumberInput
      value={value ?? null}
      onValueChange={onChange}
      onBlur={onBlur}
      name={name}
      required={required}
      disabled={disabled}
      readOnly={readOnly}
      min={shown.min}
      max={shown.max}
      step={numberStep(shown)}
      snap={false}
      clamp={false}
    >
      <NumberInputGroup>
        {unitBefore ? <NumberInputUnit className="ps-control-x pe-0">{unit.text}</NumberInputUnit> : null}
        <NumberInputControl
          placeholder={field.placeholder}
          inputMode={keypadOf(shown)}
          className={inLine ? "w-0 text-end" : cn("pe-control-x text-start", unitBefore ? "ps-inline" : "ps-control-x")}
        />
        {unit === undefined || unitBefore ? null : <NumberInputUnit>{unit.text}</NumberInputUnit>}
      </NumberInputGroup>
    </NumberInput>
  )
}

export { NumberBox }
export type { NumberBoxProps }

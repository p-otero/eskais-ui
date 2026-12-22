import { appMoney } from "../money/app-money.ts"
import { FieldType, MoneyUnits } from "./field-constants.ts"
import { saidOf } from "./field-said.ts"
import type { AnyField } from "./field.ts"

/** Whether its values are whole numbers: `integer`, or money stored in minor units. */
export function isWhole(field: AnyField): boolean {
  const { integer, units } = saidOf(field)
  if (field.type === FieldType.number) return integer === true
  return field.type === FieldType.money && (units ?? appMoney()?.units) === MoneyUnits.minor
}

import { isNumber, isRecord, isString } from "../core/guards.ts"

/** Whether an id is `held`'s, the record a relation brought. */
export const namesRecord = (id: unknown, held: unknown) =>
  isRecord(held) && (isNumber(id) || isString(id)) && String(held.id) === String(id)

/**
 * A form's values over the record they change, for what is read of both. An id that names the related record the
 * record holds leaves it there: `customer: 7` over `customer: { id: 7, name: "Ada" }`.
 */
export function valuesOver(values: unknown, record: unknown): unknown {
  if (!isRecord(record)) return values
  const own = Object.entries(isRecord(values) ? values : {}).filter(([key, value]) => !namesRecord(value, record[key]))
  return { ...record, ...Object.fromEntries(own) }
}

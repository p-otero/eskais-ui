import { ValueType } from "./constants.ts"

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === ValueType.object && value !== null && !Array.isArray(value)

export const isObject = (value: unknown): value is object => typeof value === ValueType.object && value !== null

export const isString = (value: unknown): value is string => typeof value === ValueType.string

export const isNumber = (value: unknown): value is number => typeof value === ValueType.number

export const isBoolean = (value: unknown): value is boolean => typeof value === ValueType.boolean

export const isFunction = (value: unknown): value is (...args: never[]) => unknown =>
  typeof value === ValueType.function

/** A string with text in it. */
export const isText = (value: unknown): value is string => isString(value) && value !== ""

/** A member of a set of known values, narrowed to their union. */
export function isOneOf<const Value extends string>(values: readonly Value[], value: unknown): value is Value {
  return values.some((member) => member === value)
}

/** The values of an `as const` object, as an array: `valuesOf(ServiceErrorKind)`. */
export function valuesOf<const Values extends Record<string, string>>(values: Values): Values[keyof Values][] {
  return Object.values(values).filter((value): value is Values[keyof Values] => isString(value))
}

import { JsonFormat, JsonType } from "../../core/constants.ts"
import { isBoolean, isRecord, isString } from "../../core/guards.ts"
import { invalid, shaped } from "../field-issues.ts"
import { stringJson, type TypeRules } from "../field-rules.ts"

const durationShape = /^P(?=\d|T\d)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/u
const colorShape = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/iu

export const durationRules: TypeRules = {
  issues: (_field, value, path) => (shaped(durationShape)(value) === undefined ? invalid(path) : []),
  json: () => ({ ...stringJson, format: JsonFormat.duration }),
}

export const colorRules: TypeRules = {
  issues: (_field, value, path) => (shaped(colorShape)(value) === undefined ? invalid(path) : []),
  json: () => stringJson,
}

export const tagsRules: TypeRules = {
  issues: (_field, value, path) => (isString(value) ? [] : invalid(path)),
  json: () => stringJson,
}

export const flagRules: TypeRules = {
  issues: (_field, value, path) => (isBoolean(value) ? [] : invalid(path)),
  json: () => ({ type: JsonType.boolean }),
}

export const recurrenceRules: TypeRules = {
  issues: (_field, value, path) => (isRecord(value) && isString(value.frequency) ? [] : invalid(path)),
  json: () => ({ type: JsonType.object }),
}

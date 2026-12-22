import { JsonFormat, JsonType } from "../../core/constants.ts"
import { isString } from "../../core/guards.ts"
import { TextFormat } from "../field-constants.ts"
import { badFormat, invalid, issue, say } from "../field-issues.ts"
import { stringJson, type TypeRules } from "../field-rules.ts"
import { saidOf } from "../field-said.ts"

const emailShape = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u

const formats: Partial<Record<TextFormat, string>> = {
  [TextFormat.email]: JsonFormat.email,
  [TextFormat.url]: JsonFormat.uri,
  [TextFormat.password]: JsonFormat.password,
}

export const textRules: TypeRules = {
  issues(field, value, path) {
    const { format, minLength, maxLength } = saidOf(field)
    if (!isString(value)) return invalid(path)
    if (format === TextFormat.email && !emailShape.test(value)) return badFormat(path, "email", "email")
    if (format === TextFormat.url && !URL.canParse(value)) return badFormat(path, "url", "url")
    if (minLength !== undefined && value.length < minLength)
      return [
        issue(path, "too_small", say("minLength", { min: minLength }), { origin: JsonType.string, minimum: minLength }),
      ]
    if (maxLength !== undefined && value.length > maxLength)
      return [
        issue(path, "too_big", say("maxLength", { max: maxLength }), { origin: JsonType.string, maximum: maxLength }),
      ]
    return []
  },
  json(field, stage) {
    const { format, minLength, maxLength, required } = saidOf(field)
    return {
      ...stringJson,
      format: format && formats[format],
      // Spec: a body's check refuses an empty text in a required field.
      minLength: minLength ?? (stage !== undefined && required === true ? 1 : undefined),
      maxLength,
    }
  },
}

import { JsonType, RelationKind } from "../../core/constants.ts"
import type { StandardSchema } from "../../resource/standard-schema.ts"
import { FieldType } from "../field-constants.ts"
import { fieldsJson } from "../field-json.ts"
import type { TypeRules } from "../field-rules.ts"
import { saidOf } from "../field-said.ts"
import { recordSchema } from "../field-schema.ts"
import type { Fields } from "../field.ts"

function listSchema(schema: StandardSchema, fields: Fields): StandardSchema {
  const json = () => ({ type: JsonType.array, items: fieldsJson(fields, undefined) })
  const standard = {
    version: 1 as const,
    vendor: "app-sdk",
    jsonSchema: { input: json, output: json },
    async validate(value: unknown) {
      if (!Array.isArray(value)) return { value }
      const results = await Promise.all(value.map((entry) => Promise.resolve(schema["~standard"].validate(entry))))
      const issues = results.flatMap((result, index) =>
        (result.issues ?? []).map((each) => ({ ...each, path: [index, ...(each.path ?? [])] })),
      )
      return issues.length > 0 ? { issues } : { value }
    },
  }
  return { "~standard": standard }
}

function refuseLoadedChild(parent: string, children: Fields): void {
  const loaded = Object.entries(children).find(
    ([, child]) => child.type === FieldType.relation && saidOf(child).load === true,
  )
  if (loaded)
    throw new TypeError(
      `"${parent}.${loaded[0]}" can't be loaded apart: only the record's own relations are. Send the related record inside "${parent}", with its id and what it shows, and leave \`load\` out.`,
    )
}

/** A line's or a group's fields, embedded in the record. */
export const childrenRules: TypeRules = {
  related(key, field) {
    const children = saidOf(field).fields ?? {}
    refuseLoadedChild(key, children)
    const schema = recordSchema(children)
    return [
      key,
      { kind: RelationKind.embeds, schema: field.type === FieldType.lines ? listSchema(schema, children) : schema },
    ]
  },
}

import { type Told } from "./terms.ts"
import { ReadType, type ReadSchema } from "./schema.ts"
import { FileWriter } from "./writer.ts"
import { quoted } from "./syntax.ts"
import { type Module } from "./project.ts"
const schemaNames = new WeakMap<FileWriter, Map<string, string>>()

/** Names the schema a definition's values can be read from: `order` for `order.shape.version`. */
export function nameSchema(writer: FileWriter, name: string | undefined, keys: Iterable<string>) {
  const names = new Map<string, string>()
  if (name !== undefined) for (const key of keys) names.set(key, name)
  schemaNames.set(writer, names)
}

export function propertySchema(writer: FileWriter, { key, input, read }: Told): string {
  const name = schemaNames.get(writer)?.get(key)
  const at = (input ?? read)?.at
  if (at !== undefined && writer.portable(at)) return withZod(writer, writer.text(at), at.module)
  return name === undefined
    ? `${writer.zod()}.unknown()`
    : `${name}.shape${/^[\w$]+$/u.test(key) ? `.${key}` : `[${quoted(key)}]`}`
}

function withZod(writer: FileWriter, text: string, from: Module) {
  if (/(?<![\w$.])z\./u.test(text)) writer.zod(from)
  return text
}

const zodOf: Partial<Record<ReadType, string>> = { string: "string()", number: "number()", boolean: "boolean()" }

function typedSchema(writer: FileWriter, read: ReadSchema): string {
  const z = writer.zod(read.at.module)
  const plain = zodOf[read.type]
  if (plain === undefined) return `${z}.custom<${writer.text(read.at)}>()`
  const inner = `${z}.${plain}`
  const nullable = read.nullable === true ? `${z}.nullable(${inner})` : inner
  return read.optional === true ? `${z}.optional(${nullable})` : nullable
}

const short = 60

/** The schema a `data` field takes: the property's own when it's short, else through the schema that has it. */
export function dataSchema(writer: FileWriter, told: Told): string {
  const { read } = told
  if (read?.typed === true) return typedSchema(writer, read)
  const at = read?.at
  const own = at === undefined ? undefined : writer.text(at)
  const name = schemaNames.get(writer)?.get(told.key)
  if (own !== undefined && at !== undefined && writer.portable(at) && (name === undefined || own.length <= short))
    return withZod(writer, own, at.module)
  return propertySchema(writer, told)
}

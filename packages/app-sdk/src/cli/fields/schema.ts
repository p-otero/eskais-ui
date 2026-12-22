import type { Expression, Project } from "./project.ts"
import { chainOf, elementsOf, textOf, type Span, type Step } from "./syntax.ts"

export const ReadType = {
  string: "string",
  number: "number",
  boolean: "boolean",
  enum: "enum",
  array: "array",
  object: "object",
  other: "other",
} as const
export type ReadType = (typeof ReadType)[keyof typeof ReadType]

/** What a schema says of one value, as far as the source shows it. */
export type ReadSchema = {
  readonly type: ReadType
  /** Where it's written. */
  readonly at: Expression
  readonly format?: string
  readonly optional?: boolean
  readonly nullable?: boolean
  readonly min?: string
  readonly max?: string
  readonly integer?: boolean
  readonly step?: string
  readonly title?: Expression
  readonly description?: Expression
  /** An enum's values in their order, and the expression that holds them. */
  readonly values?: readonly string[]
  readonly from?: Expression
  readonly item?: ReadSchema
  readonly properties?: ReadonlyMap<string, ReadSchema>
  /** A TypeScript type's: there is no schema to write. */
  readonly typed?: boolean
  /** Zod Mini's: it answers no JSON Schema, so 0.12 read no fields from it. */
  readonly mini?: boolean
  /** It does more than check, which no option of a field says: it fills a default, it has metadata. */
  readonly kept?: boolean
  /** It takes the spaces off its ends, as a `text` does by itself. */
  readonly trims?: boolean
  /** It may be left out, for its default. */
  readonly filled?: boolean
  /** Its metadata says it's read and not written. */
  readonly readOnly?: boolean
  /** What it says of an empty text, in words of its own. */
  readonly emptyMessage?: Expression
  /** An empty text is one of its values. */
  readonly blank?: boolean
  /** It checks more than the options of a field say: a pattern, a refinement, a message of its own. */
  readonly refined?: boolean
}

type Mutable = { -readonly [K in keyof ReadSchema]: ReadSchema[K] }

const Zod = {
  string: "string",
  number: "number",
  boolean: "boolean",
  enum: "enum",
  array: "array",
  object: "object",
  optional: "optional",
  meta: "meta",
  trim: "trim",
  register: "register",
  check: "check",
  default: "default",
  min: "min",
  max: "max",
  multipleOf: "multipleOf",
  gte: "gte",
  lte: "lte",
} as const

const zodSource = /^zod(?:\/|$)/u
const formats: Readonly<Record<string, string>> = {
  email: "email",
  url: "url",
  httpUrl: "url",
  datetime: "datetime",
  date: "date",
  time: "time",
  duration: "duration",
}
const Meta = { format: "format", title: "title", description: "description", readOnly: "readOnly" } as const

// Spec: the names JSON Schema has for them, in a schema's metadata.
const metaFormats: Readonly<Record<string, string>> = {
  email: "email",
  uri: "url",
  url: "url",
  date: "date",
  dateTime: "datetime",
  "date-time": "datetime",
  time: "time",
  duration: "duration",
  password: "password",
}
const strings = new Set([
  "uuid",
  "uuidv4",
  "uuidv7",
  "guid",
  "cuid",
  "cuid2",
  "ulid",
  "nanoid",
  "base64",
  "jwt",
  "e164",
])
const integers = new Set(["int", "int32", "uint32"])
const wrappers = new Set(["optional", "nullable", "nullish", "readonly", "_default", "prefault", "catch"])
const numeric = /^-?[\d_.]+(?:e\d+)?$/u

const without = (properties: ReadonlyMap<string, ReadSchema>, keys: ReadonlySet<string>, kept: boolean) =>
  new Map([...properties].filter(([key]) => keys.has(key) === kept))

/** Reads schemas from the source: Zod's, Zod Mini's, and a `defineValues`' `schema`. */
export class SchemaReader {
  readonly project: Project

  constructor(project: Project) {
    this.project = project
  }

  read(expression: Expression, depth = 0): ReadSchema {
    const other: ReadSchema = { type: ReadType.other, at: expression }
    if (depth > 12) return other
    const at = this.project.value(expression)
    const chain = chainOf(at.module, at.span)
    if (chain === undefined) return other
    const steps = [chain.root, ...chain.steps]
    const imported = at.module.imports.get(chain.root.name)
    if (imported !== undefined && zodSource.test(imported.from) && chain.root.call === undefined)
      return this.#zod({ module: at.module, span: expression === at ? at.span : at.span }, steps.slice(1), depth)
    return this.#named(at, steps, depth) ?? other
  }

  #named(at: Expression, steps: readonly Step[], depth: number): ReadSchema | undefined {
    const [root, ...rest] = steps
    if (root === undefined || root.call !== undefined || rest.length === 0) return undefined
    const [first] = rest
    const whole =
      first === undefined || first.call !== undefined
        ? undefined
        : this.project.within(at.module, root.name, first.name)
    if (whole !== undefined) {
      const read = this.read(whole, depth + 1)
      return rest.length === 1 ? { ...read, at } : this.#from(read, whole, rest.slice(1), at, depth)
    }
    const named = this.project.named(at.module, root.name, at.span.start)
    if (named === undefined) return undefined
    const from = this.project.value(named)
    return this.#from(this.read(from, depth + 1), from, rest, at, depth)
  }

  /** What `rest` makes of a schema another name holds. */
  #from(
    held: ReadSchema,
    from: Expression,
    rest: readonly Step[],
    at: Expression,
    depth: number,
  ): ReadSchema | undefined {
    if (rest.length === 1 && rest[0]?.name === "schema") {
      const values = this.valuesIn(from)
      if (values !== undefined) return { type: ReadType.enum, at, ...values }
    }
    if (held.type === ReadType.other) {
      const member = this.project.member({ module: at.module, span: at.span })
      return member === undefined ? undefined : { ...this.read(member, depth + 1), at }
    }
    if (rest[0]?.name === "shape") {
      const property = held.properties?.get(rest[1]?.name ?? "")
      return property === undefined ? undefined : this.#methods({ ...property, at }, rest.slice(2), at, depth)
    }
    if (rest[0]?.name === "element")
      return held.item === undefined ? undefined : this.#methods({ ...held.item, at }, rest.slice(1), at, depth)
    return this.#methods({ ...held, at }, rest, at, depth)
  }

  /** The values of a `defineValues(Enum, …)` or an enum's object or list. */
  valuesIn(expression: Expression): { values: readonly string[]; from: Expression } | undefined {
    const at = this.project.value(expression)
    const call = chainOf(at.module, at.span)?.root
    const first = call?.call?.args[0]
    if (call?.name === "defineValues" && first !== undefined) {
      const said = { module: at.module, span: first }
      // Spec: `defineValues({ paid: "Paid" })` names each value and words it; an enum's object came with more.
      if (call.call?.args.length === 1 && textOf(at.module, first).startsWith("{")) {
        const values = [...(this.project.entries(said)?.keys() ?? [])]
        return values.length === 0 ? undefined : { values, from: expression }
      }
      return this.valuesIn(said)
    }
    const list = elementsOf(at.module, at.span)
    if (list !== undefined) {
      const values = list.map((span) => this.project.string({ module: at.module, span }))
      return values.every((value) => value !== undefined) ? { values, from: expression } : undefined
    }
    const entries = this.project.entries(at)
    if (entries === undefined) return undefined
    const values = [...entries].map(([, value]) => this.project.string(value))
    return values.length > 0 && values.every((value) => value !== undefined) ? { values, from: expression } : undefined
  }

  #zod(at: Expression, steps: readonly Step[], depth: number): ReadSchema {
    const { module } = at
    const [first, ...rest] = steps
    const other: ReadSchema = { type: ReadType.other, at }
    if (first === undefined) return other
    if ((first.name === "iso" || first.name === "coerce") && first.call === undefined) {
      const read = this.#zod(at, rest, depth)
      return first.name === "coerce" ? { ...other, refined: true } : read
    }
    const args = first.call?.args ?? []
    const inner = (index = 0) => {
      const span = args[index]
      return span === undefined ? other : { ...this.read({ module, span }, depth + 1), at }
    }
    const base = (): ReadSchema => {
      const { name } = first
      if (name === Zod.string) return { type: ReadType.string, at }
      if (strings.has(name)) return { type: ReadType.string, at, refined: true }
      const format = formats[name]
      if (format !== undefined)
        return { type: ReadType.string, format, at, ...(this.#words(module, args) ? { refined: true } : {}) }
      if (name === Zod.number) return { type: ReadType.number, at }
      if (integers.has(name)) return { type: ReadType.number, integer: true, at }
      if (name === Zod.boolean || name === "stringbool") return { type: ReadType.boolean, at }
      if (name === Zod.enum || name === "nativeEnum") {
        const values = args[0] === undefined ? undefined : this.valuesIn({ module, span: args[0] })
        return values === undefined ? other : { type: ReadType.enum, at, ...values }
      }
      if (name === Zod.array)
        return { type: ReadType.array, at, item: { ...inner(), at: { module, span: args[0] ?? at.span } } }
      if (name === Zod.object || name === "strictObject" || name === "looseObject")
        return this.#object(at, args[0], depth)
      if (wrappers.has(name)) return this.#wrapped(inner(), name)
      if (["extend", "safeExtend", "omit", "pick", "partial", "merge"].includes(name))
        return this.#shaped(inner(), name, module, args.slice(1), depth)
      return other
    }
    const read = this.#methods(base(), rest, at, depth)
    const from = module.imports.get(chainOf(module, at.span)?.root.name ?? "")?.from
    return from === "zod/mini" || from === "zod/v4-mini" ? { ...read, mini: true } : read
  }

  #object(at: Expression, span: Span | undefined, depth: number): ReadSchema {
    const entries = span === undefined ? undefined : this.project.entries({ module: at.module, span })
    if (entries === undefined) return { type: ReadType.other, at }
    const properties = new Map([...entries].map(([key, value]) => [key, { ...this.read(value, depth + 1), at: value }]))
    return { type: ReadType.object, at, properties }
  }

  #wrapped(read: ReadSchema, name: string): ReadSchema {
    if (name === Zod.optional) return { ...read, optional: true }
    if (name === "nullable") return { ...read, nullable: true }
    if (name === "nullish") return { ...read, optional: true, nullable: true }
    if (name === "readonly") return read
    return { ...read, refined: true }
  }

  #shaped(
    read: ReadSchema,
    name: string,
    module: Expression["module"],
    args: readonly Span[],
    depth: number,
  ): ReadSchema {
    const { properties } = read
    if (properties === undefined) return { type: ReadType.other, at: read.at }
    const span = args[0]
    if (name === "extend" || name === "safeExtend" || name === "merge") {
      const added =
        span === undefined
          ? undefined
          : name === "merge"
            ? this.read({ module, span }, depth + 1)
            : this.#object({ module, span }, span, depth)
      if (added?.properties === undefined) return { type: ReadType.other, at: read.at }
      return { ...read, properties: new Map([...properties, ...added.properties]) }
    }
    const chosen = span === undefined ? undefined : this.project.entries({ module, span })
    if (span !== undefined && chosen === undefined) return { type: ReadType.other, at: read.at }
    const keys = new Set(chosen?.keys() ?? properties.keys())
    if (name === "omit") return { ...read, properties: without(properties, keys, false) }
    if (name === "pick") return { ...read, properties: without(properties, keys, true) }
    return {
      ...read,
      properties: new Map(
        [...properties].map(([key, each]) => [key, keys.has(key) ? { ...each, optional: true } : each]),
      ),
    }
  }

  #words = (module: Expression["module"], args: readonly Span[]) =>
    args.some((span) => /^(?:["'`{(]|msg\b)/u.test(textOf(module, span)))

  #methods(read: ReadSchema, steps: readonly Step[], at: Expression, depth: number): ReadSchema {
    let now: Mutable = { ...read, at }
    const { module } = at
    for (const { name, call } of steps) {
      const args = call?.args ?? []
      const amount = args[0] === undefined ? undefined : textOf(module, args[0])
      const plain = amount !== undefined && numeric.test(amount) && args.length === 1
      if (name === Zod.check) now = this.#checks(now, module, args)
      else if (name === Zod.trim || name === "describe" || name === Zod.meta || name === Zod.register) {
        if (name === "describe" && args[0] !== undefined) now.description = { module, span: args[0] }
        if (name === Zod.meta && args[0] !== undefined) {
          now = this.#meta(now, this.project.entries({ module, span: args[0] }))
        }
        // Spec: metadata of another registry, or that this can't read, stays with the schema.
        if (name === Zod.register) now.kept = true
        if (name === Zod.trim) now.trims = true
      } else if (name === "or") {
        // Spec: the usual `z.email().or(z.literal(""))` is a text that may be empty; any other union has no one type.
        const empty = now.type === ReadType.string && /^[\w$.]*literal\((["'])\1\)$/u.test(amount ?? "")
        now = empty ? { type: ReadType.string, at, blank: true, refined: true } : { type: ReadType.other, at }
      } else if (name === Zod.default) now = { ...now, optional: false, filled: true, kept: true }
      else if (wrappers.has(name)) now = this.#wrapped(now, name)
      else if (["extend", "safeExtend", "omit", "pick", "partial", "merge"].includes(name))
        now = { ...this.#shaped(now, name, module, args, depth), at }
      else if (name === Zod.array) now = { type: ReadType.array, at, item: { ...now } }
      else if (formats[name] !== undefined && now.type === ReadType.string) now.format = formats[name]
      else if (name === "nonempty" && args.length === 0) now.min = "1"
      else if (this.#asksOne(name, amount, args.length)) this.#notEmpty(now, module, args.at(-1)!)
      else this.#limit(now, name, amount, plain, args.length)
    }
    return now
  }

  #meta(read: Mutable, words: ReadonlyMap<string, Expression> | undefined): Mutable {
    if (words === undefined) return { ...read, kept: true }
    const now = { ...read }
    for (const [name, found] of words) {
      const format = name === Meta.format ? metaFormats[this.project.string(found) ?? ""] : undefined
      if (name === Meta.title) now.title = found
      else if (name === Meta.description) now.description = found
      else if (format !== undefined && now.type === ReadType.string) now.format = format
      else if (name === Meta.readOnly && textOf(found.module, found.span) === "true") now.readOnly = true
      else now.kept = true
    }
    return now
  }

  // Spec: Zod Mini's checks are the methods Zod has, by other names.
  #checks(read: Mutable, module: Expression["module"], args: readonly Span[]): Mutable {
    const now = { ...read }
    for (const span of args) {
      const chain = chainOf(module, span)
      const step = chain?.steps[0]
      const given = step?.call?.args ?? []
      const amount = given[0] === undefined ? undefined : textOf(module, given[0])
      const name = step === undefined || chain?.steps.length !== 1 ? "" : step.name
      const known = (
        { minLength: "min", minimum: "min", gte: "min", maxLength: "max", maximum: "max", lte: "max" } as const
      )[name]
      if (name === Zod.trim) {
        now.trims = true
        continue
      }
      this.#limit(
        now,
        known ?? name,
        amount,
        amount !== undefined && numeric.test(amount) && given.length === 1,
        given.length,
      )
    }
    return now
  }

  #asksOne = (name: string, amount: string | undefined, count: number) =>
    (name === Zod.min && amount === "1" && count === 2) || (name === "nonempty" && count === 1)

  #notEmpty(now: Mutable, module: Expression["module"], message: Span) {
    now.min = "1"
    if (now.type === ReadType.string && /^(?:["'`]|msg\b)/u.test(textOf(module, message)))
      now.emptyMessage = { module, span: message }
    else now.refined = true
  }

  #limit(now: Mutable, name: string, amount: string | undefined, plain: boolean, count: number) {
    if ((name === Zod.min || name === Zod.gte) && plain && amount !== undefined) now.min = amount
    else if ((name === Zod.max || name === Zod.lte) && plain && amount !== undefined) now.max = amount
    else if (name === "nonnegative" && count === 0) now.min = "0"
    else if ((name === Zod.multipleOf || name === "step") && plain && amount !== undefined) now.step = amount
    else if (integers.has(name) && count === 0) now.integer = true
    // Spec: over 0 is at least 1 for a whole number.
    else if (name === "positive" && count === 0 && now.integer === true) now.min = "1"
    else if (name !== "strict" && name !== "loose" && name !== "passthrough" && name !== "catchall") now.refined = true
  }
}

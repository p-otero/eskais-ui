import { everyVerb, otherVerbs, writes, type Askable } from "./can.ts"
import type { OldResource } from "./old-resource.ts"
import type { Expression } from "./project.ts"
import { arrowOf, textOf } from "./syntax.ts"
import type { FileWriter } from "./writer.ts"

// Spec: a name, or a call of one, can be asked once per verb; a function written there would be copied for each.
const nameable = /^[\w$.]+(?:\([^=]*\))?$/u
const verbName = /^verb(?:\s*:\s*([\w$]+))?$/u
const statement = /^\s*(?:export\s+)?(?:const\s+([\w$]+)|return\b)/u

export type SharedCan = {
  readonly verbs: readonly string[]
  /** The rule as a function of its own, to write above the definition. */
  readonly before?: string
}

function rowType(writer: FileWriter, { types, options }: OldResource): string | undefined {
  if (types !== undefined) return types
  const schema = options?.get("schema")
  const name = schema === undefined ? "" : writer.text(schema)
  return /^[\w$]+$/u.test(name) ? `${writer.zod()}.infer<typeof ${name}>` : undefined
}

function ownName(writer: FileWriter, old: OldResource, key: string | undefined): string | undefined {
  const { text, code } = writer.module
  const said = statement.exec(text.slice(text.lastIndexOf("\n", old.start) + 1, old.start))
  const name = said === null ? undefined : (said[1] ?? key)
  if (name === undefined) return undefined
  const base = name.replaceAll(/[^\w$]+(\w?)/gu, (_all, next: string) => next.toUpperCase())
  return [`${base}Can`, `${base}Rule`].find(
    (own) => !new RegExp(`(?<![\\w$.])${own.replaceAll("$", "\\$")}(?![\\w$])`, "u").test(code),
  )
}

// Spec: a name a condition tests has its narrower type only inside it; what's read off an object never does.
function readsTested({ module, span }: Expression, tested: string): boolean {
  const names = [...tested.matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*(?![\w$]|\s*\??\.)/gu)].map(([name]) => name)
  const code = module.code.slice(span.start, span.end)
  return names.some((name) => new RegExp(`(?<![\\w$.])${name.replaceAll("$", "\\$")}(?![\\w$])`, "u").test(code))
}

type Rule = { readonly text: string; readonly byVerb: boolean }
type RuleOptions = { readonly context: string; readonly action: string }

// Spec: the rule still reads its `verb`, which it gets apart from what it's asked now.
function ruleText(writer: FileWriter, can: Expression, { context, action }: RuleOptions): Rule {
  const { module, span } = can
  const arrow = arrowOf(module, span)
  const parameter = arrow?.params[0]
  const list = parameter === undefined ? undefined : /^\{([^{}]*)\}/u.exec(textOf(module, parameter))?.[1]
  const names = list
    ?.split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "")
  const verb = names?.map((name) => verbName.exec(name)).find((match) => match !== null)
  const isWhole = names?.some((name) => name.startsWith("...")) === true
  if (arrow !== undefined && names !== undefined && !isWhole) {
    const rest = names.filter((name) => !verbName.test(name))
    const head = rest.length === 0 ? "()" : `({ ${rest.join(", ")} }: ${context})`
    const rule = `${head}: ${writer.sdkType("CanAnswer")} => ${module.text.slice(arrow.body.start, span.end)}`
    return verb === undefined
      ? { text: rule, byVerb: false }
      : { text: `(${verb[1] ?? "verb"}: ${action}) => ${rule}`, byVerb: true }
  }
  const text = writer.text(can)
  const asked = nameable.test(text) ? text : `(${text})`
  return { text: `(verb: ${action}) => (context: ${context}) => ${asked}({ ...context, verb })`, byVerb: true }
}

/** A `can` whose verbs can't be told apart, asked once per verb: it still gets the `verb` it reads. */
export function sharedCan(
  writer: FileWriter,
  old: OldResource,
  can: Expression,
  {
    asks: { readOnly, also },
    key,
    tested,
  }: {
    readonly asks: Askable
    readonly key: string | undefined
    /** The condition it hangs on. */
    readonly tested?: string
  },
): SharedCan | undefined {
  const verbs = [...everyVerb, ...otherVerbs.filter((verb) => also.includes(verb))].filter(
    (verb) => !(readOnly && writes.has(verb)),
  )
  const text = writer.text(can)
  const isRule = arrowOf(can.module, can.span) !== undefined
  const isApart = (isRule || nameable.test(text)) && (tested === undefined || !readsTested(can, tested))
  const row = isApart ? rowType(writer, old) : undefined
  const own = row === undefined ? undefined : ownName(writer, old, key)
  const action = writer.fromSdk("ResourceAction")
  if (row !== undefined && own !== undefined) {
    const context = `${writer.sdkType("CanContext")} & { readonly row: ${row} | undefined }`
    const rule = ruleText(writer, can, { context, action })
    return {
      verbs: verbs.map((verb) => `${verb}: ${own}${rule.byVerb ? `(${action}.${verb})` : ""}`),
      before: `const ${own} = ${rule.text}\n\n`,
    }
  }
  if (!nameable.test(text) && tested === undefined) return undefined
  const asked = nameable.test(text) ? text : `(${text})`
  return { verbs: verbs.map((verb) => `${verb}: (context) => ${asked}({ ...context, verb: ${action}.${verb} })`) }
}

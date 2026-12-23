import { ValueType } from "../core/constants.ts"
import {
  appSdkImports,
  applyEdits,
  argumentsAt,
  closing,
  codeOnly,
  lineAt,
  propertiesAt,
  rewriteImports,
  usesName,
  type Edit,
  type MigrationNote,
} from "./migrate-source.ts"

const optionKeys =
  /^\{\s*(?:on|as|partial|label|values|onSuccess|closeOnSuccess|input|enabled|session|selection)\s*[:,}]/u
const namedOptions = /options$/iu
const wrapped =
  /^\{\s*kind\s*:\s*(?:(?:Action)?TargetKind\.|["'])(none|row|rows)["']?\s*(?:,\s*(row|rows)\s*(?::\s*([\s\S]+?))?)?\s*,?\s*\}(?:\s+as\s+const)?$/u
const none = "none"
const targetNote = (text: string) =>
  `\`${text}\` was an ActionTarget: \`on\` takes its row, its rows or \`view.selection.on(rows)\` (\`on: order\`).`

type Hook = { name: string; target: number; input?: number; options?: number; arity?: number; runNow?: true }

// Spec: where each 0.12 call took its target, its input and its options; `arity`, a call that has only that many.
const hooks: readonly Hook[] = [
  { name: "useActionForm", target: 1, options: 2 },
  { name: "useAction", target: 1 },
  { name: "useActionDialog", target: 1, options: 2 },
  { name: "runAction", target: 2, input: 3, arity: 5 },
  { name: "runActionNow", target: 2, runNow: true },
]
const parts = ["ActionForm", "ActionFormDialog", "ResourceActionButton"]

function unwrapped(text: string): string | undefined {
  const match = wrapped.exec(text.trim())
  if (match === null) return undefined
  const [, kind, key, value] = match
  if (kind === none) return key === undefined ? none : undefined
  if (key !== kind) return undefined
  return value?.trim() ?? key
}

function onText(target: string, note: (text: string) => void): string | undefined {
  if (target === ValueType.undefined) return undefined
  const row = unwrapped(target)
  if (row === none) return undefined
  if (row !== undefined) return row
  note(target)
  return target
}

function joined(entries: readonly string[], options: string | undefined): string {
  const inner =
    options === undefined
      ? ""
      : options.startsWith("{") && options.endsWith("}")
        ? options.slice(1, -1).trim().replace(/,$/u, "")
        : `...${options}`
  const all = inner === "" ? entries : [...entries, inner]
  return all.length === 0 ? "" : `{ ${all.join(", ")} }`
}

const OptionKey = { on: "on", input: "input" } as const
const property = (key: string, value: string) => (value === key ? key : `${key}: ${value}`)

// Spec: a 0.12 ActionTarget literal always names its `kind`, so an object literal without one is already options
// (`{ onDone }`), whatever its keys.
function isOptionsLiteral(text: string): boolean {
  if (!text.startsWith("{") || !text.endsWith("}")) return false
  const properties = propertiesAt(text, codeOnly(text), 0)?.properties
  return properties !== undefined && properties.every(({ key }) => key !== undefined && key !== "kind")
}

const isOptions = (text: string) => optionKeys.test(text) || namedOptions.test(text) || isOptionsLiteral(text)

function hookEdit(hook: Hook, args: readonly string[], note: (text: string) => void): string[] | undefined {
  const target = args[hook.target]
  if (target === undefined) return undefined
  if (hook.runNow === true) {
    if (args.length < 5 || args.length > 7) return undefined
    const [client = "", action = "", , layer = "", notify = "", onDone, overrides] = args
    const on = onText(target, note)
    const given = (key: string, value: string | undefined) =>
      value === undefined || value === ValueType.undefined ? [] : [property(key, value)]
    return [
      action,
      `{ ${[...given("on", on), property("client", client), property("layer", layer), property("notify", notify), ...given("onSuccess", onDone), ...given("overrides", overrides)].join(", ")} }`,
    ]
  }
  if (hook.arity !== undefined && args.length !== hook.arity) return undefined
  const last = Math.max(hook.target, hook.input ?? 0, hook.options ?? 0)
  if (hook.arity === undefined && (args.length > last + 1 || (args.length === hook.target + 1 && isOptions(target))))
    return undefined
  const on = onText(target, note)
  const input = hook.input === undefined ? undefined : args[hook.input]
  const entries = [
    ...(on === undefined ? [] : [property(OptionKey.on, on)]),
    ...(input === undefined || input === ValueType.undefined ? [] : [property(OptionKey.input, input)]),
  ]
  const object = joined(entries, hook.options === undefined ? undefined : args[hook.options])
  const head = args.slice(0, hook.target)
  if (hook.arity !== undefined) return [...head, object === "" ? "{}" : object, ...args.slice(last + 1)]
  return object === "" ? head : [...head, object]
}

function partEdits(source: string, code: string, note: (at: number, text: string) => void): Edit[] {
  const edits: Edit[] = []
  for (const match of code.matchAll(new RegExp(`<(?:${parts.join("|")})(?![\\w$.])`, "gu"))) {
    let at = match.index + match[0].length
    while (at < code.length && code[at] !== ">") {
      if (code[at] === "{") {
        at = closing(code, at) + 1
        if (at === 0) break
        continue
      }
      const prop = /^\s+target\s*=\s*\{/u.exec(code.slice(at))
      if (prop !== null) {
        const open = at + prop[0].length - 1
        const close = closing(code, open)
        if (close === -1) break
        const target = source.slice(open + 1, close).trim()
        const row = unwrapped(target)
        const start = at + (prop[0].length - prop[0].trimStart().length)
        if (row === none) edits.push({ start: at, end: close + 1, text: "" })
        else {
          if (row === undefined) note(start, target)
          edits.push({ start, end: close + 1, text: `on={${row ?? target}}` })
        }
        at = close + 1
        continue
      }
      at += 1
    }
  }
  return edits
}

/**
 * 0.13's one word for what an action acts on: `on`, a row, rows or `view.selection.on(rows)`. The hooks take it in
 * their options (`useAction(action, { on })`), `runAction` with the input (`{ on, input }`), the blocks as a prop, and
 * a 0.12 target literal becomes its row or rows.
 */
export function migrateHooks(source: string): { source: string; notes: MigrationNote[] } {
  const code = codeOnly(source)
  const names = appSdkImports(source).flatMap((declaration) => declaration.names)
  const notes: MigrationNote[] = []
  const note = (at: number, text: string) => notes.push({ line: lineAt(source, at), message: targetNote(text) })
  const edits: Edit[] = []
  for (const hook of hooks) {
    const imported = names.find((name) => name.name === hook.name && !name.type)
    if (imported === undefined) continue
    for (const match of code.matchAll(new RegExp(`(?<![\\w$.])${imported.alias}\\s*(?:<[^()]*>)?\\s*\\(`, "gu"))) {
      const open = match.index + match[0].length - 1
      const parsed = argumentsAt(source, code, open)
      if (parsed === undefined) continue
      const rewritten = hookEdit(hook, parsed.args, (text) => {
        note(open, text)
      })
      if (rewritten !== undefined) edits.push({ start: open, end: parsed.end, text: `(${rewritten.join(", ")})` })
    }
  }
  edits.push(...partEdits(source, code, note))
  for (const match of code.matchAll(/\.selection\.actionTarget\s*\(/gu)) {
    const at = match.index + match[0].indexOf("actionTarget")
    edits.push({ start: at, end: at + "actionTarget".length, text: "on" })
  }
  for (const match of code.matchAll(/\.run\s*\(\s*\{/gu)) {
    const open = match.index + match[0].length - 1
    const close = closing(code, open)
    if (close === -1) continue
    const row = unwrapped(source.slice(open, close + 1))
    if (row !== undefined && row !== none) edits.push({ start: open, end: close + 1, text: row })
  }
  const rewritten = applyEdits(source, edits)
  const kinds = names.filter(
    (name) =>
      (name.name === "ActionTargetKind" || name.name === "TargetKind") &&
      usesName(source, name.alias) &&
      !usesName(rewritten, name.alias),
  )
  if (kinds.length === 0) return { source: rewritten, notes }
  return { source: rewriteImports(rewritten, new Set(kinds.map((name) => name.alias)), []), notes }
}

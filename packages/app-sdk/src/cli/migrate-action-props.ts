import {
  applyEdits,
  codeOnly,
  lineAt,
  rewriteImports,
  usesName,
  type Edit,
  type MigrationNote,
} from "./migrate-source.ts"

const bound = /\b(?:const|let)\s+([\w$]+)\s*=\s*useAction\s*\(/gu

const escaped = (name: string) => name.replaceAll("$", "\\$")

function attributes(name: string) {
  const n = escaped(name)
  const refused = `(?:${n}\\.allowed\\s*!==\\s*true|!\\s*${n}\\.allowed)`
  const pending = `${n}\\.isPending`
  return {
    disabled: new RegExp(
      `\\s+disabled=\\{\\s*(?:${refused}(?:\\s*\\|\\|\\s*${pending})?|${pending}\\s*\\|\\|\\s*${refused})\\s*\\}`,
      "u",
    ),
    reason: new RegExp(`\\s+(?:tooltip|title)=\\{\\s*refusalReason\\(\\s*${n}\\.allowed\\s*\\)\\s*\\}`, "u"),
    press: new RegExp(`\\s+onClick=\\{\\s*\\(\\s*\\)\\s*=>\\s*(?:void\\s+)?${n}\\.run\\(\\s*\\)\\s*\\}`, "u"),
    ownPress: new RegExp(`\\s+onClick=\\{[^]*?\\b${n}\\.run\\(`, "u"),
  }
}

/** The names a file binds to `useAction(…)`, outside comments and strings. */
export const actionNames = (source: string): string[] =>
  [...codeOnly(source).matchAll(bound)].map((match) => match[1] ?? "")

const boundTo = /\b(?:const|let)\s+([\w$]+)\s*=\s*useAction\s*\(\s*([\w$]+)?/gu
const takenApart = /\b(?:const|let)\s*\{[^}]*\bprops\b[^}]*\}\s*=\s*useAction\s*\(\s*([\w$]+)?/gu

/** The action of each `const { props } = useAction(action)`, whose spread can't be told from another one. */
export const propsTakenApart = (source: string): (string | undefined)[] =>
  [...codeOnly(source).matchAll(takenApart)].map((match) => match[1])

/** Each name a file binds to `useAction(action, …)`, with the action's name when the call passes it by one. */
export const actionsBound = (source: string): Map<string, string | undefined> =>
  new Map([...codeOnly(source).matchAll(boundTo)].map((match) => [match[1] ?? "", match[2]]))

const declared = /\b(?:const|let)\s+([\w$]+)\s*=\s*defineAction\s*(?:<[^>(]*>)?\s*\(/gu
const confirms = /\bconfirm\s*(?::(?!\s*false\b)|[,}])/u
const external = /\breach\s*:\s*(?:Reach\.external\b|["']external["'])/u
const noConfirm = /\bconfirm\s*:\s*false\b/u

const openers = new Set(["(", "{", "["])
const closers = new Set([")", "}", "]"])

// Spec: the object literal that opens at `open`, every nested value blanked, so only its own keys show.
function ownKeys(code: string, open: number): string {
  let depth = 0
  let out = ""
  for (let at = open; at < code.length; at += 1) {
    const char = code[at] ?? ""
    if (openers.has(char)) depth += 1
    out += depth <= 1 || char === "\n" ? char : " "
    if (closers.has(char)) depth -= 1
    if (depth === 0) break
  }
  return out
}

const keyObject = (code: string, keys: string, offset: number, key: string) => {
  const found = new RegExp(`\\b${key}\\s*:`, "u").exec(keys)
  if (found === null) return ""
  let at = offset + found.index + found[0].length
  while (/\s/u.test(code[at] ?? "")) at += 1
  return code[at] === "{" ? ownKeys(code, at) : ""
}

/**
 * Whether each action a file declares with `defineAction` asks before it runs: a `confirm` key other than `false`, or
 * `reach: Reach.external` in its `effects` without `confirm: false`. Only the definition's own keys count, never a
 * `confirm` inside a value, a comment or a string.
 */
export function actionsDeclared(source: string): Map<string, boolean> {
  const code = codeOnly(source)
  return new Map(
    [...code.matchAll(declared)].map((match) => {
      const brace = code.indexOf("{", match.index + match[0].length)
      const keys = brace === -1 ? "" : ownKeys(code, brace)
      const effects = keyObject(code, keys, brace, "effects")
      const asks = confirms.test(keys) || ((external.test(effects) || external.test(keys)) && !noConfirm.test(keys))
      return [match[1] ?? "", asks]
    }),
  )
}

function tagEnd(code: string, open: number): number | undefined {
  let depth = 0
  for (let at = open + 1; at < code.length; at += 1) {
    const char = code[at]
    if (char === "{") depth += 1
    else if (char === "}") depth -= 1
    else if (char === ">" && depth === 0) return at + 1
  }
  return undefined
}

/**
 * 0.13's `useAction().props` is a button's `disabled`, its reason, `aria-busy`, the confirmation and the press: a
 * 0.12 button that wired `disabled`, `tooltip={refusalReason(x.allowed)}` and `onClick={() => x.run()}` by hand
 * spreads it instead. A press of its own that runs with an input stays, and is listed: it skips the confirmation.
 */
export function migrateActionProps(source: string): { source: string; notes: MigrationNote[] } {
  const code = codeOnly(source)
  const names = actionNames(source)
  if (names.length === 0) return { source, notes: [] }
  const edits: Edit[] = []
  const notes: MigrationNote[] = []
  for (const tag of code.matchAll(/<[A-Z][\w$.]*/gu)) {
    const end = tagEnd(code, tag.index)
    if (end === undefined) continue
    const text = source.slice(tag.index, end)
    for (const name of names) {
      const found = attributes(name)
      const disabled = found.disabled.exec(text)
      if (disabled === null) continue
      const at = (match: RegExpExecArray) => ({
        start: tag.index + match.index,
        end: tag.index + match.index + match[0].length,
      })
      edits.push({ ...at(disabled), text: ` {...${name}.props}` })
      const reason = found.reason.exec(text)
      if (reason !== null) edits.push({ ...at(reason), text: "" })
      const press = found.press.exec(text)
      if (press !== null) edits.push({ ...at(press), text: "" })
      else if (found.ownPress.test(text)) {
        notes.push({
          line: lineAt(source, tag.index),
          message: `${name}.props runs it on a press, asking first when it confirms; this onClick of your own runs past that. Pass the input as \`useAction(action, { on, input })\` and drop the onClick.`,
        })
      }
      break
    }
  }
  if (edits.length === 0) return { source, notes }
  const rewritten = applyEdits(source, edits)
  const imports = usesName(rewritten, "refusalReason")
    ? rewritten
    : rewriteImports(rewritten, new Set(["refusalReason"]), [])
  return { source: imports, notes }
}

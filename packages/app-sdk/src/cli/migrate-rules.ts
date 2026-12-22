import {
  appSdkImports,
  applyEdits,
  codeOnly,
  lineAt,
  propertiesAt,
  type Edit,
  type MigrationNote,
} from "./migrate-source.ts"

const permissionNote =
  "give defineApp `permissions` (an `as const` object of the names `GET /me` sends) and `me: () => api.me()`, then decide in a `can`: `can: ({ has }) => has(Permission.ordersRefund)`, or the row's own `({ row }) => row?.can?.refund`. A rule on the input (`input.amount`) goes in the input's schema or the server: `can` never gets the input."

const previewNote =
  "an action no longer previews: say what it changes in its `confirm` (`title`, `description`), and let the backend answer the call."

const agentNote =
  "an action says who it asks with `confirm: true` (the person who presses sees a dialog, and an agent asks its person) and `agent` (`AgentPolicy.ask` makes only an agent ask, `AgentPolicy.never` keeps it from agents); `action.agent` reads it."

const listed: readonly (readonly [string, string])[] = [
  ["definePermissions", `definePermissions is gone: ${permissionNote}`],
  ["defineCapability", "defineCapability is gone: put its check in the action's `can`."],
  ["useCapability", "useCapability is gone: the action's `can` turns its button off with the reason."],
  [
    "defineApprovals",
    "defineApprovals is gone: approvals are the backend's. A call that waits answers 202 with its `reason`, and `run` resolves `{ ok: false, reason: ActionFailure.pending, message }`.",
  ],
  ["ApprovalSource", "ApprovalSource is gone: approvals are the backend's, a 202 with its `reason`."],
  [
    "usePermissionSession",
    "usePermissionSession is gone: render `<DataLayer app={app}>`, which reads `app.me()`, or pass the user from the server.",
  ],
  [
    "nextPermissionSession",
    "nextPermissionSession is gone: read the user with `nextSession` or your own cookie read, decide with `app.as(user)`, and pass the user to `<DataLayer app user>`.",
  ],
  ["sessionPayload", "sessionPayload is gone: the browser reads the user itself, `GET /me` through `app.me`."],
  ["SessionPayload", "SessionPayload is gone: the browser reads the user itself, `GET /me` through `app.me`."],
  ["hasRole", `hasRole is gone: send the role's permissions in \`GET /me\`; ${permissionNote}`],
  ["permitted", "permitted is gone: filter with `app.as(user).check(…)`."],
  [
    "allows",
    "allows is gone: `app.as(user).check(target, { on })` answers a Decision, `usePermission(name)` a boolean.",
  ],
  ["GrantScope", `GrantScope is gone with grants: ${permissionNote}`],
  ["useActionPreview", `useActionPreview is gone: ${previewNote}`],
  ["createActionPreview", `createActionPreview is gone: ${previewNote}`],
  ["ActionPreview", `ActionPreview is gone: ${previewNote}`],
  ["PreviewRecord", `PreviewRecord is gone: ${previewNote}`],
  ["Reach", `Reach is gone: ${agentNote}`],
  ["Effects", `Effects is gone: ${agentNote}`],
]

const actionMakers = ["defineAction", "defineBulkAction"]
const resourceKey = "resource"

// Spec: the span covers the property with its trailing comma and space, so removing it leaves the literal well formed.
function propertySpan(
  code: string,
  open: number,
  end: number,
  key: string,
): { start: number; end: number } | undefined {
  let depth = 0
  for (let index = open; index < end; index += 1) {
    const char = code[index] ?? ""
    if ("([{".includes(char)) depth += 1
    else if (")]}".includes(char)) depth -= 1
    else if (depth === 1 && code.startsWith(key, index) && /[\s{,]/u.test(code[index - 1] ?? "")) {
      const found = new RegExp(String.raw`^${key}\s*:\s*[\w$.]+\s*,?\s*`, "u").exec(code.slice(index, end))
      if (found) return { start: index, end: index + found[0].length }
    }
  }
  return undefined
}

function callAround(code: string, at: number): string {
  let depth = 0
  for (let index = at - 1; index >= 0; index -= 1) {
    const char = code[index] ?? ""
    if (")]}".includes(char)) depth += 1
    else if ("([{".includes(char)) {
      if (depth > 0) depth -= 1
      else if (char === "(") return /[\w$]*$/u.exec(code.slice(0, index).trimEnd())?.[0] ?? ""
    }
  }
  return ""
}

const workKeys = new Set(["run", "undo"])
const targetParameter = /^\s*(?:async\s*)?\(?\s*(?:\{[^}]*\}|target\b)/u
const positionalParameter = /^\s*(?:async\s*)?(?:\(\s*[\w$]+\s*[:,)=]|[\w$]+\s*=>|function\b)/u
const noRows = new Set(["undefined", "void", "never"])

function typeArguments(text: string): string[] {
  const found: string[] = []
  let depth = 0
  let from = 0
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at] ?? ""
    if ("<([{".includes(char)) depth += 1
    else if (">)]}".includes(char) && text[at - 1] !== "=") depth -= 1
    else if (char === "," && depth === 0) {
      found.push(text.slice(from, at).trim())
      from = at + 1
    }
  }
  const last = text.slice(from).trim()
  return last === "" ? found : [...found, last]
}

// Spec: 0.12's `defineAction<T, I, R>(options)`. 0.13 keeps that order after a resource or a schema, but an action of
// neither takes `<I, R, E>` when it has no rows, and names its rows apart: `defineAction<T>()<I, R, E>(options)`.
function typeArgumentsNote(args: readonly string[]): string {
  const [rows = "", ...rest] = args
  const after = rest.length === 0 ? "" : `<${rest.join(", ")}>`
  if (noRows.has(rows))
    return `defineAction's type arguments are \`<Input, Result, Errors>\` for an action of no rows: drop the row type, \`defineAction${after}({ … })\`.`
  return `a row action with no resource names its row type apart now: \`defineAction<${rows}>()${after}({ … })\` (or \`defineAction<${rows}>()({ … })\`, the rest read from \`run\`), or takes the row's schema first, \`defineAction(schema, { … })\`.`
}

const canNote =
  "an action's `can` gets one object now, `({ row, has, user })`, not `(row, session)`: `can: ({ row }) => row?.can?.refund`. A row action checked with no row (⌘K, an agent's list, a select-all) gets `row: undefined`, so read it with `row?.`."

/**
 * Step 5 of the 0.13 migration: `defineAction({ resource: orders, … })` becomes `defineAction(orders, { … })`, with a
 * note on the row `run` now gets; what permissions, capabilities, approvals and the session payload became is listed.
 */
export function migrateRules(source: string): { source: string; notes: MigrationNote[] } {
  const declarations = appSdkImports(source)
  const imported = new Set(declarations.flatMap((declaration) => declaration.names.map((name) => name.alias)))
  if (imported.size === 0) return { source, notes: [] }
  const code = codeOnly(source)
  const edits: Edit[] = []
  const notes: MigrationNote[] = []
  const note = (at: number, message: string) => notes.push({ line: lineAt(source, at), message })

  for (const maker of actionMakers.filter((name) => imported.has(name)))
    for (const match of code.matchAll(new RegExp(String.raw`(?<![\w$.])${maker}\s*(?:<([^()]*)>)?\(\s*\{`, "gu"))) {
      const brace = code.indexOf("{", match.index + match[0].length - 1)
      const literal = propertiesAt(source, code, brace)
      if (literal === undefined) continue
      const keys = new Set(literal.properties.map((property) => property.key))
      const resource = literal.properties.find((property) => property.key === resourceKey)
      const from = match.index + match[0].indexOf("<") + 1
      const generics =
        match[1] === undefined ? [] : typeArguments(source.slice(from, match.index + match[0].lastIndexOf(">")))
      if (maker === "defineAction" && resource === undefined && generics.length > 0)
        note(match.index, typeArgumentsNote(generics))
      const can = literal.properties.find((property) => property.key === "can")
      if (can !== undefined && positionalParameter.test(can.value)) note(can.start, canNote)
      const span = resource === undefined ? undefined : propertySpan(code, brace, literal.end, resourceKey)
      if (resource !== undefined && span !== undefined) {
        edits.push({ start: brace, end: brace, text: `${resource.value}, ` })
        edits.push({ start: span.start, end: span.end, text: "" })
      } else if (resource !== undefined)
        note(match.index, `${maker} takes the resource first now: \`${maker}(orders, { … })\`.`)
      const works = literal.properties.filter((property) => workKeys.has(property.key ?? ""))
      // Spec: a global action without a resource is the same before and after unless its work reads the target.
      const reading = works.find((work) => targetParameter.test(work.value))
      if (works.length > 0 && (resource !== undefined || reading !== undefined))
        note(
          reading?.start ?? match.index,
          `${maker}'s \`run\` and \`undo\` get the row first now, \`(row, input, context)\`: the rows for a bulk action, nothing for a global one, never an \`ActionTarget\`.`,
        )
      if (keys.has("preview")) note(match.index, `\`preview\` is gone: ${previewNote}`)
      if (keys.has("requires") || keys.has("visible"))
        note(
          match.index,
          `\`requires\` and \`visible\` are gone: \`can: ({ has }) => has(Permission.x)\`, and \`|| Hidden\` leaves the control out.`,
        )
    }

  for (const maker of actionMakers.filter((name) => imported.has(name)))
    for (const match of code.matchAll(
      new RegExp(String.raw`(?<![\w$.])${maker}\s*(?:<[^()]*>)?\(\s*[\w$.]+\s*,\s*\{`, "gu"),
    )) {
      const literal = propertiesAt(source, code, match.index + match[0].length - 1)
      if (literal?.properties.some((property) => property.key === "preview") === true)
        note(match.index, `\`preview\` is gone: ${previewNote}`)
    }

  for (const [name, message] of listed)
    if (imported.has(name))
      for (const match of code.matchAll(new RegExp(String.raw`(?<![\w$.])${name}\b`, "gu"))) {
        if (declarations.some((declaration) => match.index >= declaration.start && match.index < declaration.end))
          continue
        note(match.index, message)
        break
      }
  if (imported.has("defineCapability"))
    for (const match of code.matchAll(/(?<![\w$.])capabilities\s*:/gu))
      if (!callAround(code, match.index).endsWith("Service"))
        note(match.index, "An action's `capabilities` are gone: move each check into the action's `can`.")

  if (edits.length === 0) return { source, notes }
  return { source: applyEdits(source, edits), notes }
}

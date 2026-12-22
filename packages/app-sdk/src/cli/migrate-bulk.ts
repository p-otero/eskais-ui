import { propertiesIn, removal, valueOf, type Property } from "./migrate-properties.ts"
import {
  appSdkImports,
  applyEdits,
  closing,
  codeOnly,
  importsAppSdk,
  lineAt,
  rewriteImports,
  rootEntry,
  usesName,
  type Edit,
  type MigrationNote,
} from "./migrate-source.ts"

const Runs = { row: "row", bulk: "bulk", global: "global" } as const
type Runs = (typeof Runs)[keyof typeof Runs]

const bulkNote =
  "an action on a selection is `defineBulkAction` now, which runs on one row and on a selection: its `batch` gets the rows (`{ succeeded, failed }`, or nothing for every row), its `each` one row, and a `request` whose path doesn't name the record goes once with every id. `success` gets the `BulkResult`."
const bulkAloneNote =
  "`scope: ActionScope.bulk` alone is gone: `defineBulkAction` runs on one row and on a selection; an action that must not run on one row says so in its `can` (`row !== undefined`)."
const returnsNote =
  "this run's answer was its result: `defineBulkAction`'s is a `BulkResult`. Move what reads it to `success`, or keep a `defineAction` on one row."
const typedNote = "`defineBulkAction<T, I, E>` takes no answer type: rewrite its type arguments by hand."
const undoNote = "`undo` gets the `BulkResult` now, after the rows: check what it reads."
const unreadNote =
  "`scope` is `ActionScope.row` or `ActionScope.global` now, never a list: an action on a selection is `defineBulkAction`."
const transitionNote = "a transition on a selection says `bulk: true` now, and still runs on one row."

function runsIn(value: string): readonly (Runs | undefined)[] {
  const listed = /^\[(.*)\]$/su.exec(value)?.[1] ?? value
  return listed
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "")
    .map((entry) => {
      const name = /^(?:[\w$]+\.)?(\w+)$/u.exec(entry)?.[1] ?? /^["'](\w+)["']$/u.exec(entry)?.[1]
      return Object.values(Runs).find((runs) => runs === name)
    })
}

// Spec: a block body with no `return <value>` answered nothing a screen read, so `batch` takes it as it is.
function answersNothing(source: string, property: Property): boolean {
  const value = valueOf(source, property)
  const arrow = /^(?:async\s+)?(?:\([^)]*\)|[\w$]+)\s*=>\s*\{/u.exec(value)
  return arrow !== null && !/\breturn\s+[^\s;}]/u.test(value)
}

type Notes = (at: number, text: string) => void

type Call = { nameStart: number; nameEnd: number; typed: boolean; open: number }

function callEdits(source: string, code: string, call: Call, bulkName: string, note: Notes): Edit[] {
  const close = closing(code, call.open)
  if (close === -1) return []
  const properties = propertiesIn(code, call.open, close)
  // oxlint-disable-next-line p-otero/no-loose-semantic-literals -- the option's name in the code migrate reads
  const scopeAt = properties.findIndex((property) => property.key === "scope")
  const scope = properties[scopeAt]
  if (scope === undefined) return []
  const runs = runsIn(valueOf(source, scope))
  if (runs.includes(undefined) || runs.length === 0) {
    note(scope.start, unreadNote)
    return []
  }
  const value = valueOf(source, scope)
  const listed = value.startsWith("[")
  if (!runs.includes(Runs.bulk)) {
    if (!listed) return []
    if (runs.length === 1) return [{ start: scope.valueStart, end: scope.end, text: value.slice(1, -1).trim() }]
    note(scope.start, unreadNote)
    return []
  }
  if (!runs.includes(Runs.row) || runs.includes(Runs.global)) {
    note(scope.start, bulkAloneNote)
    return []
  }
  const run = properties.find((property) => property.key === "run")
  const request = properties.find((property) => property.key === "request")
  const mechanical = run === undefined ? request !== undefined : answersNothing(source, run)
  if (!mechanical || call.typed) {
    note(scope.start, call.typed ? typedNote : run === undefined ? bulkNote : returnsNote)
    return []
  }
  note(scope.start, bulkNote)
  if (properties.some((property) => property.key === "undo")) note(scope.start, undoNote)
  return [
    { start: call.nameStart, end: call.nameEnd, text: bulkName },
    removal(properties, scopeAt),
    ...(run === undefined ? [] : [{ start: run.start, end: run.valueStart, text: "batch: " }]),
  ]
}

type Span = { start: number; end: number }

function transitionEdits(code: string, actions: readonly Span[], note: Notes): Edit[] {
  const edits: Edit[] = []
  for (const match of code.matchAll(/(?<![\w$.])scope\s*:\s*\[([^\]]*)\]/gu)) {
    if (actions.some((span) => span.start <= match.index && match.index < span.end)) continue
    const runs = runsIn(`[${match[1] ?? ""}]`)
    if (!runs.includes(Runs.bulk)) continue
    note(match.index, transitionNote)
    if (runs.length === 2 && runs.includes(Runs.row))
      edits.push({ start: match.index, end: match.index + match[0].length, text: "bulk: true" })
  }
  return edits
}

/**
 * 0.13's bulk: `defineAction(…, { scope: [ActionScope.row, ActionScope.bulk] })` is `defineBulkAction`, with `batch`
 * for a `run` that answers nothing and as it is for a `request`; a transition's is `bulk: true`. A run that answers, a
 * bulk alone and a `scope` it can't read are listed.
 */
export function migrateBulk(source: string): { source: string; notes: MigrationNote[] } {
  if (!importsAppSdk(source)) return { source, notes: [] }
  const names = appSdkImports(source).flatMap((declaration) => declaration.names)
  const define = names.find((name) => name.name === "defineAction" && !name.type)
  const code = codeOnly(source)
  const notes: MigrationNote[] = []
  const note: Notes = (at, message) => notes.push({ line: lineAt(source, at), message })
  const bulkName = names.find((name) => name.name === "defineBulkAction")?.alias ?? "defineBulkAction"
  const edits: Edit[] = []
  const actions: Span[] = []
  if (define !== undefined) {
    const call = new RegExp(`(?<![\\w$.])${define.alias}(\\s*<[^\\n]*?>)?\\s*\\(\\s*(?:\\w+\\s*,\\s*)?\\{`, "gu")
    for (const match of code.matchAll(call)) {
      const found = {
        nameStart: match.index,
        nameEnd: match.index + define.alias.length,
        typed: match[1] !== undefined,
        open: match.index + match[0].length - 1,
      }
      actions.push({ start: found.open, end: closing(code, found.open) })
      edits.push(...callEdits(source, code, found, bulkName, note))
    }
  }
  edits.push(...transitionEdits(code, actions, note))
  if (edits.length === 0) return { source, notes }
  const rewritten = applyEdits(source, edits)
  const removed = new Set(
    names
      .filter(
        (name) => (name.name === "defineAction" || name.name === "ActionScope") && !usesName(rewritten, name.alias),
      )
      .map((name) => name.alias),
  )
  const added = rewritten.includes(`${bulkName}(`) ? [{ name: "defineBulkAction", entry: rootEntry, type: false }] : []
  return { source: rewriteImports(rewritten, removed, added), notes }
}

import { FeedbackPlace } from "../core/constants.ts"
import {
  appSdkImports,
  applyEdits,
  closing,
  codeOnly,
  importsAppSdk,
  lineAt,
  rewriteImports,
  usesName,
  type Edit,
  type MigrationNote,
} from "./migrate-source.ts"
import { objectAt, propertiesIn, removal, valueOf, type Property } from "./migrate-properties.ts"

const actionDefinitions = ["defineAction", "defineBulkAction"]
const Key = { success: "success", error: "error", confirm: "confirm" } as const
const placeValue = /^(?:Feedback|FeedbackPlace)\.(\w+)$/u
const successPlaceNote =
  "an action's success has no place now: its words are `success`, and where every success shows is `defineApp({ feedback: { success: { place } } })`."
const errorPlaceNote =
  "an action's failure has no place now: set `place` on the reason or code in `defineErrors`, or for the whole app in `defineApp({ feedback: { error: { place } } })`."
const ownPlaceNote =
  "an action's own error has no place now: set `place` on its code in `defineErrors({ codes })`, or on its reason."
const keyNote =
  "each error is keyed by its status or code now, which is also `run`'s reason for it: read `action.errors[409]` or `action.errors.code_name` where this code read the old name."
const unwordedNote =
  "this error gives no words: `error` keys each status or code to its words, `false` for no notice, or a function of the error."
const mutationsNote =
  "`defineErrors`' `mutations` is gone: where a success or failure shows, and its words without the action's own, is `defineApp({ feedback: { success, error } })`."
const externalNote =
  "`effects: { reach: Reach.external }` is `confirm: true` now: a person's press shows a dialog and an agent asks its person first. For the agent's question without a dialog, write `agent: AgentPolicy.ask` instead."
const effectsNote =
  "`effects` is gone: `confirm: true` asks the person who presses and makes an agent ask its person, `agent: AgentPolicy.ask` makes only an agent ask, `agent: AgentPolicy.never` keeps it from agents."
const external = /^(?:[\w$]+\.external|["']external["'])$/u
const shorthandNote =
  "`onDone` is `onSuccess` now, with `{ action, id, result, is }`: `{ onSuccess: onDone }`, or rename it."

type Notes = (at: number, text: string) => void

// Spec: 0.12 put a place where the words go (`success: FeedbackPlace.silent`); silent is no notice, toast the default.
function successWords(source: string, property: Property, note: Notes): string | undefined {
  const given = valueOf(source, property)
  const place = placeValue.exec(given)?.[1]
  if (place === undefined) return given
  if (place === FeedbackPlace.silent) return "false"
  if (place !== FeedbackPlace.toast) note(property.start, successPlaceNote)
  return undefined
}

function errorEntry(source: string, code: string, entry: Property, note: Notes): string | undefined {
  if (!objectAt(code, entry)) return undefined
  const inner = propertiesIn(code, entry.valueStart, closing(code, entry.valueStart))
  const read = (key: string) => {
    const found = inner.find((property) => property.key === key)
    return found === undefined ? undefined : valueOf(source, found)
  }
  if (read("feedback") !== undefined) note(entry.start, ownPlaceNote)
  const status = read("status")
  const key = read("code") ?? (status !== undefined && /^\d+$/u.test(status) ? status : undefined)
  const message = read("message")
  if (key === undefined || message === undefined) {
    note(entry.start, message === undefined ? unwordedNote : keyNote)
    return undefined
  }
  return `${/^"[\w$]+"$/u.test(key) ? key.slice(1, -1) : key}: ${message}`
}

const renamed = (property: Property): Edit => ({ start: property.start, end: property.valueStart, text: "error: " })

function errorEdits(source: string, code: string, properties: readonly Property[], note: Notes): Edit[] {
  const errorsAt = properties.findIndex((property) => property.key === "errors")
  const failureAt = properties.findIndex((property) => property.key === "failure")
  const errors = properties[errorsAt]
  const failure = properties[failureAt]
  if (errors === undefined) return failure === undefined ? [] : [renamed(failure)]
  if (!objectAt(code, errors)) {
    note(errors.start, keyNote)
    return []
  }
  const entries = propertiesIn(code, errors.valueStart, closing(code, errors.valueStart))
  const replies = entries.map((entry) => errorEntry(source, code, entry, note))
  if (replies.some((reply) => reply === undefined)) return []
  note(errors.start, keyNote)
  if (failure !== undefined)
    note(failure.start, "the error each key doesn't match now says nothing of its own: `failure` was its words.")
  return [
    { start: errors.start, end: errors.end, text: `error: { ${replies.join(", ")} }` },
    ...(failure === undefined ? [] : [removal(properties, failureAt)]),
  ]
}

// Spec: 0.12's `reach: Reach.external` confirmed a press and made an agent ask; other reaches changed nothing.
function effectsEdits(source: string, code: string, properties: readonly Property[], note: Notes): Edit[] {
  const effectsAt = properties.findIndex((property) => property.key === "effects")
  const effects = properties[effectsAt]
  if (effects === undefined) return []
  const inner = objectAt(code, effects) ? propertiesIn(code, effects.valueStart, closing(code, effects.valueStart)) : []
  const reach = inner.find((property) => property.key === "reach")
  if (!objectAt(code, effects) || inner.some((property) => property.key !== "reach")) {
    note(effects.start, effectsNote)
    return []
  }
  if (reach === undefined || !external.test(valueOf(source, reach))) return [removal(properties, effectsAt)]
  note(effects.start, externalNote)
  if (properties.some((property) => property.key === Key.confirm)) return [removal(properties, effectsAt)]
  return [{ start: effects.start, end: effects.end, text: "confirm: true" }]
}

function optionEdits(source: string, code: string, open: number, note: Notes): Edit[] {
  const close = closing(code, open)
  if (close === -1) return []
  const properties = propertiesIn(code, open, close)
  const edits = [...errorEdits(source, code, properties, note), ...effectsEdits(source, code, properties, note)]
  const successAt = properties.findIndex((property) => property.key === Key.success)
  const feedbackAt = properties.findIndex((property) => property.key === "feedback")
  const success = properties[successAt]
  const feedback = properties[feedbackAt]
  const own = success === undefined ? undefined : successWords(source, success, note)
  if (success !== undefined && own === undefined) edits.push(removal(properties, successAt))
  else if (success !== undefined && own !== valueOf(source, success))
    edits.push({ start: success.valueStart, end: success.end, text: own ?? "" })
  if (feedback === undefined) return edits
  if (!objectAt(code, feedback)) {
    note(feedback.start, errorPlaceNote)
    return edits
  }
  const inner = propertiesIn(code, feedback.valueStart, closing(code, feedback.valueStart))
  const placed = inner.find((property) => property.key === Key.success)
  const words = placed === undefined ? undefined : successWords(source, placed, note)
  if (inner.some((property) => property.key === Key.error)) note(feedback.start, errorPlaceNote)
  edits.push(
    words === undefined || success !== undefined
      ? removal(properties, feedbackAt)
      : { start: feedback.start, end: feedback.end, text: `success: ${words}` },
  )
  return edits
}

function defineErrorsEdits(code: string, open: number, note: Notes): Edit[] {
  const close = closing(code, open)
  if (close === -1) return []
  const properties = propertiesIn(code, open, close)
  const edits: Edit[] = []
  for (const property of properties) {
    if (property.key === "mutations") note(property.start, mutationsNote)
    if ((property.key !== "reasons" && property.key !== "codes") || !objectAt(code, property)) continue
    const end = closing(code, property.valueStart)
    for (const match of code.slice(property.valueStart, end).matchAll(/(?<![\w$.])feedback(?=\s*:)/gu)) {
      const at = property.valueStart + match.index
      edits.push({ start: at, end: at + "feedback".length, text: "place" })
    }
  }
  return edits
}

function onDoneEdits(code: string, note: Notes): Edit[] {
  const edits: Edit[] = []
  for (const match of code.matchAll(/(?<![\w$.])onDone(?=\s*[:=])/gu))
    edits.push({ start: match.index, end: match.index + "onDone".length, text: "onSuccess" })
  for (const match of code.matchAll(/(?<=[{,][ \t]*)onDone(?=[ \t]*[,}])/gu)) note(match.index, shorthandNote)
  return edits
}

/**
 * 0.13's outcomes: an action's `feedback.success` is `success`, `failure` is `error` and `errors.x.message` is `error`
 * keyed by the status or code `x` declares; a list's or a hook's `onDone` is `onSuccess`; `defineErrors`' reasons and
 * codes take `place`; `effects: { reach: Reach.external }` is `confirm: true`, and any other reach goes. A failure's place,
 * an own error's, `mutations` and an `effects` it can't read are listed.
 */
export function migrateOutcomes(source: string): { source: string; notes: MigrationNote[] } {
  const everyName = appSdkImports(source).flatMap((declaration) => declaration.names)
  const blocks = /from\s+["']@\/components\/ui\/(?:resource|nav)-/u.test(source)
  if (!importsAppSdk(source) && !blocks) return { source, notes: [] }
  const code = codeOnly(source)
  const edits: Edit[] = []
  const notes: MigrationNote[] = []
  const note: Notes = (at, message) => notes.push({ line: lineAt(source, at), message })
  for (const name of everyName.filter((imported) => !imported.type)) {
    const call = new RegExp(`(?<![\\w$.])${name.alias}\\s*(?:<[^\\n]*?>)?\\s*\\(\\s*(?:\\w+\\s*,\\s*)?\\{`, "gu")
    const defines = actionDefinitions.includes(name.name)
    if (!defines && name.name !== "defineErrors") continue
    for (const match of code.matchAll(call)) {
      const open = match.index + match[0].length - 1
      edits.push(...(defines ? optionEdits(source, code, open, note) : defineErrorsEdits(code, open, note)))
    }
  }
  edits.push(...onDoneEdits(code, note))
  const rewritten = applyEdits(source, edits)
  const places = everyName.filter(
    (name) =>
      (name.name === "FeedbackPlace" || name.name === "Reach") &&
      usesName(source, name.alias) &&
      !usesName(rewritten, name.alias),
  )
  if (edits.length === 0 || places.length === 0) return { source: rewritten, notes }
  return { source: rewriteImports(rewritten, new Set(places.map((name) => name.alias)), []), notes }
}

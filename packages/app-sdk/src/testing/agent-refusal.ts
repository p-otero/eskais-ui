import { RefusalKind } from "../core/constants.ts"
import { isOneOf, isRecord, isString, isText, valuesOf } from "../core/guards.ts"

/**
 * Why an agent's step didn't run: the app refused it (`refused`), the state doesn't offer it (`unavailable`), the
 * bridge's `allow` said no (`disallowed`), it waits for a person (`needsPerson`), or the person said no (`declined`).
 */
export const AgentRefusalKind = {
  ...RefusalKind,
  disallowed: "disallowed",
  needsPerson: "needs-person",
  declined: "declined",
} as const
export type AgentRefusalKind = (typeof AgentRefusalKind)[keyof typeof AgentRefusalKind]

/** A step that failed because something refused it, read from the bridge's failure. */
export type AgentRefusal = {
  readonly kind: AgentRefusalKind
  /** The action refused, when the failure names it. */
  readonly action: string | undefined
  /** A structured refusal's code, when it carries one; otherwise `undefined`, and `kind` stands in for it. */
  readonly code: string | undefined
  /** Why, without the action's tag. */
  readonly reason: string
  /** The bridge's whole message. */
  readonly message: string
}

const tagKinds = [RefusalKind.refused, RefusalKind.unavailable] as const
// Spec: Eskais UI's `ActionRefusedError` and App SDK's `AppActionRefusedError` end their message in
// `[refused:<action>]` or `[unavailable:<action>]`, after the sentence in the app's language.
const refusalTag = /\s*\[([a-z-]+):([^\]\s]+)\]\s*$/u
// Spec: UI SDK's bridge words these failures itself (0.1.0-beta.25), and puts this before the error of a press.
const needsPerson = /^Needs a person: "(.*)"\./su
const declined = /^The person said no to "(.*)"\./su
const blocked = /^The app refused (\S+) on /u
const pressFailed = /^Pressed "[^"]*"(?:, after opening \S+)?, and its action failed: /u

const textOf = (value: unknown) => (isString(value) ? value : undefined)

/**
 * Reads a refusal from a failed step: `result.error` from `agent.act()` or the WebMCP `act` tool, its `message`, or the
 * error itself. Reads a structured refusal's `action`, `code` and `reason` when it has them, and the trailing tag
 * otherwise. Returns `null` for a failure that isn't a refusal, like a label that names no component.
 */
export function agentRefusalOf(failure: unknown): AgentRefusal | null {
  const fields = isRecord(failure) ? failure : {}
  const message = textOf(failure) ?? textOf(fields.message) ?? ""
  const structured = {
    action: textOf(fields.action),
    code: textOf(fields.code),
    reason: textOf(fields.reason),
    kind: textOf(fields.kind),
  }
  const tag = refusalTag.exec(message)
  const tagKind = tag?.[1]
  if (tag && isOneOf(tagKinds, tagKind))
    return {
      kind: tagKind,
      action: structured.action ?? tag[2],
      code: structured.code,
      reason: structured.reason ?? message.slice(0, tag.index).replace(pressFailed, ""),
      message,
    }
  const person = needsPerson.exec(message) ?? declined.exec(message)
  if (person)
    return {
      kind: needsPerson.test(message) ? AgentRefusalKind.needsPerson : AgentRefusalKind.declined,
      action: structured.action,
      code: structured.code,
      reason: person[1] ?? message,
      message,
    }
  const refusedByAllow = blocked.exec(message)
  if (refusedByAllow)
    return {
      kind: AgentRefusalKind.disallowed,
      action: refusedByAllow[1],
      code: structured.code,
      reason: message,
      message,
    }
  if (isOneOf(valuesOf(AgentRefusalKind), structured.kind) && isText(structured.reason))
    return {
      kind: structured.kind,
      action: structured.action,
      code: structured.code,
      reason: structured.reason,
      message,
    }
  return null
}

/** What a refusal must say: its action, its code (or kind) and words of its reason. */
export type AgentRefusalMatch = {
  readonly action?: string
  /** A structured refusal's code, or its kind (`AgentRefusalKind`) where it has no code. */
  readonly code?: string
  /** Text in the reason or the message, or a pattern either matches. A localized prefix doesn't affect it. */
  readonly reason?: string | RegExp
}

/** The ways `refusal` differs from `match`, as sentences; empty when it matches. */
export function refusalMismatches(refusal: AgentRefusal, match: AgentRefusalMatch): string[] {
  const problems: string[] = []
  if (match.action !== undefined && refusal.action !== match.action)
    problems.push(`it refused ${refusal.action ?? "an unnamed action"}, not ${match.action}`)
  if (match.code !== undefined && match.code !== refusal.code && match.code !== refusal.kind)
    problems.push(`its code is ${refusal.code ?? refusal.kind}, not ${match.code}`)
  const { reason } = match
  if (reason !== undefined) {
    const says = (text: string) => (isString(reason) ? text.includes(reason) : reason.test(text))
    if (!says(refusal.reason) && !says(refusal.message)) problems.push(`its reason doesn't say ${String(reason)}`)
  }
  return problems
}

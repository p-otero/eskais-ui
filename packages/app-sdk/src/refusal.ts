import { RefusalKind } from "./constants.ts"
import { isRecord, isString } from "./guards.ts"

/** A permission or rule that says no, with why: the reason reaches people (a tooltip) and agents (the error). */
export type Refusal = { allowed: false; reason: string }

/** What a permission check answers: `true`, or a `Refusal` with its reason. A plain `false` has no reason to show. */
export type Allowed = true | Refusal

export function isRefusal(value: unknown): value is Refusal {
  return isRecord(value) && value.allowed === false && isString(value.reason)
}

export function refuse(reason: string): Refusal {
  return { allowed: false, reason }
}

/**
 * Reads a check's answer: `true` and `undefined` allow, a `Refusal` keeps its reason, and `false` refuses with
 * `fallback` (the dictionary's "not allowed" text), since it carries none of its own.
 */
export function toAllowed(answer: boolean | Refusal | undefined, fallback: string): Allowed {
  if (answer === undefined || answer === true) return true
  if (answer === false) return refuse(fallback)
  return answer
}

/** The first refusal among several checks, or `true` when every one allows. */
export function firstRefusal(...answers: Allowed[]): Allowed {
  return answers.find((answer): answer is Refusal => answer !== true) ?? true
}

const sentenceEnd = /[.!?…]\s*$/

/** A reason as the end of a sentence, without its own full stop: `"Block it first."` → `"Block it first"`. */
export function clause(reason: string) {
  return reason.trim().replace(sentenceEnd, "")
}

/**
 * Thrown by an App SDK controller when an action called from code or by an agent doesn't run. The message ends with
 * the same `[refused:action]` or `[unavailable:action]` tag as Eskais UI's `action-refusal`, so its
 * `parseActionRefusal` reads either, and UI SDK's agent bridge fails the step with the sentence.
 */
export class AppActionRefusedError extends Error {
  override name = "ActionRefusedError"
  readonly action: string
  readonly kind: RefusalKind
  /** The sentence for people, without the tag. */
  readonly text: string

  constructor(action: string, kind: RefusalKind, text: string) {
    super(`${text} [${kind}:${action}]`)
    this.action = action
    this.kind = kind
    this.text = text
  }
}

/** `` `list` isn't available: <why>. `` */
export function unavailableError(action: string, why: string) {
  return new AppActionRefusedError(action, RefusalKind.unavailable, `${action} isn't available: ${clause(why)}.`)
}

/** `` `customers.block` was refused. `` or `` `update` was refused: <why>. `` */
export function refusedError(action: string, why?: string) {
  const text = why === undefined ? `${action} was refused.` : `${action} was refused: ${clause(why)}.`
  return new AppActionRefusedError(action, RefusalKind.refused, text)
}

/** `` `get` failed: <why>. ``, for a service error behind an agent's step: a failure, not a refusal. */
export function failedError(action: string, why: string, cause?: unknown) {
  return new Error(`${action} failed: ${clause(why)}.`, { cause })
}

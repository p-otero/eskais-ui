import { DecisionKind, Oversight, RefusalKind } from "./constants.ts"
import { isOneOf, isRecord, isString, isText, valuesOf } from "./guards.ts"
import type { DataLabels } from "./data-labels.ts"
import { ownText } from "../i18n/current-locale.ts"
import { refusalEn } from "../i18n/catalog-en-parts.ts"

const english = { refusal: refusalEn }

/**
 * What must happen before it runs: an agent's person says yes through the bridge's `allow` (a person's own press needs
 * none: the block confirms).
 */
export type Requirement = { readonly kind: typeof Oversight.confirm; readonly reason: string }

export type AllowedDecision = { readonly kind: typeof DecisionKind.allowed }

export type DeniedDecision = {
  readonly kind: typeof DecisionKind.denied
  readonly code: RefusalKind
  /** The sentence, in the app's language: never a catalog key. */
  readonly reason: string
  /** What decided: `<action>:can`, `<resource>:can`, or `server` for a 403. */
  readonly rule?: string | undefined
}

export type ApprovalDecision = {
  readonly kind: typeof DecisionKind.needsApproval
  readonly requirements: readonly Requirement[]
  /** The first requirement's. */
  readonly reason: string
}

/** Whether something may run, from `check`, from a run's `ActionRefusedError`, from an agent's failed step and from a 403's body. */
export type Decision = AllowedDecision | DeniedDecision | ApprovalDecision

/** A decision that stops a run. */
export type Refused = DeniedDecision | ApprovalDecision

const allowedOnce: AllowedDecision = Object.freeze({ kind: DecisionKind.allowed })

export function allowedDecision(): AllowedDecision {
  return allowedOnce
}

export function deniedDecision(
  reason: string,
  options: { code?: RefusalKind; rule?: string | undefined } = {},
): DeniedDecision {
  const { code = RefusalKind.refused, rule } = options
  return { kind: DecisionKind.denied, code, reason, ...(rule === undefined ? {} : { rule }) }
}

/** Not decided yet: disabled, and `reason` says what it waits for (who's signed in, a record), never a refusal. */
export function unknownDecision(reason: string, rule?: string): DeniedDecision {
  return deniedDecision(reason, { code: RefusalKind.unknown, rule })
}

export const isUnknown = (decision: Decision): boolean =>
  decision.kind === DecisionKind.denied && decision.code === RefusalKind.unknown

export function approvalDecision(requirements: readonly Requirement[]): ApprovalDecision {
  return { kind: DecisionKind.needsApproval, requirements, reason: requirements[0]?.reason ?? "" }
}

export const isAllowed = (decision: Decision): decision is AllowedDecision => decision.kind === DecisionKind.allowed
export const isDenied = (decision: Decision): decision is DeniedDecision => decision.kind === DecisionKind.denied

/** Why it isn't allowed, or `undefined` when it is: a disabled button's tooltip. */
export const reasonOf = (decision: Decision): string | undefined => (isAllowed(decision) ? undefined : decision.reason)

/** A `can`'s or a session's refusal with its sentence; `key` is the catalog key it was worded from. */
export type Denial = { readonly allowed: false; readonly reason: string; readonly key?: string | undefined }

/** A raw answer that refuses with `reason`. */
export const denial = (reason: string): Denial => ({ allowed: false, reason })

export const isDenial = (value: unknown): value is Denial =>
  isRecord(value) && value.allowed === false && isString(value.reason)

/** What a `can`, a session or a permission answers: `true` or `undefined` allow, `false` refuses, a string is the reason. */
export type DecisionAnswer = boolean | string | Denial | Decision | undefined

export function isDecision(value: unknown): value is Decision {
  if (!isRecord(value) || !isOneOf(valuesOf(DecisionKind), value.kind)) return false
  if (value.kind === DecisionKind.denied) return isOneOf(valuesOf(RefusalKind), value.code) && isString(value.reason)
  if (value.kind === DecisionKind.needsApproval) return Array.isArray(value.requirements) && isString(value.reason)
  return true
}

/** An answer as a decision: `false` refuses with `fallback`; `rule` names what answered when the answer doesn't. */
export function toDecision(answer: DecisionAnswer, fallback: string, rule?: string): Decision {
  if (answer === undefined || answer === true) return allowedOnce
  if (answer === false) return deniedDecision(fallback, { rule })
  if (isString(answer)) return deniedDecision(answer === "" ? fallback : answer, { rule })
  if ("kind" in answer)
    return answer.kind === DecisionKind.denied && answer.reason === "" ? { ...answer, reason: fallback } : answer
  return deniedDecision(answer.reason === "" ? fallback : answer.reason, { rule: answer.key ?? rule })
}

/** One decision from several: the first denial wins, and confirmations add up. */
export function combine(...decisions: Decision[]): Decision {
  const first = decisions.find(isDenied)
  if (first) return first
  const pending = decisions.filter(
    (decision): decision is ApprovalDecision => decision.kind === DecisionKind.needsApproval,
  )
  if (pending.length > 0) return approvalDecision(pending.flatMap((decision) => decision.requirements))
  return allowedOnce
}

/** How a refusal is worded: `DataLabels["refusal"]`. */
export type RefusalWording = DataLabels["refusal"]

const sentenceEnd = /[.!?…]\s*$/

function clause(reason: string) {
  return reason.trim().replace(sentenceEnd, "")
}

const packageWording: RefusalWording = {
  unavailable: (action, reason) => ownText(english, "refusal.unavailable", { action, reason }),
  refused: (action) => ownText(english, "refusal.refused", { action }),
  refusedBecause: (action, reason) => ownText(english, "refusal.refusedBecause", { action, reason }),
}

// Spec: Eskais UI's `parseActionRefusal` reads `[refused:<action>]` and `[unavailable:<action>]` only.
function tagOf(decision: Refused) {
  if (decision.kind === DecisionKind.needsApproval) return RefusalKind.unavailable
  return decision.code === RefusalKind.unavailable || decision.code === RefusalKind.unknown
    ? RefusalKind.unavailable
    : RefusalKind.refused
}

function sentenceOf(action: string, decision: Refused, wording: RefusalWording) {
  const reason = clause(decision.reason)
  if (tagOf(decision) === RefusalKind.unavailable) return wording.unavailable(action, reason)
  return reason === "" ? wording.refused(action) : wording.refusedBecause(action, reason)
}

/**
 * What a `run` of your own throws when the backend took the call and a person decides it later (a 202): the result is
 * `pending` with `reason` as its message. The package's REST services throw it for a 202 themselves.
 */
export class PendingError extends Error {
  override name = "PendingError"
}

/**
 * What a run throws when the backend did the work and its answer isn't what the action's `returns` says: `paths` are
 * the fields it couldn't read. Never retried: the result is `unreadable`, and the rows are read again.
 */
export class UnreadableAnswerError extends Error {
  override name = "UnreadableAnswerError"
  readonly paths: readonly string[]

  constructor(message: string, paths: readonly string[]) {
    super(message)
    this.paths = paths
  }
}

/** Whether the backend took the call, so there is nothing to send again: a 202, or an answer `returns` can't read. */
export const tookTheCall = (failure: unknown): failure is PendingError | UnreadableAnswerError =>
  failure instanceof PendingError || failure instanceof UnreadableAnswerError

/**
 * What a run throws when its decision isn't `allowed`. Its message is the sentence in the app's language and ends with
 * the `[refused:action]` or `[unavailable:action]` tag Eskais UI's `parseActionRefusal` reads; `decision` holds it in fields.
 */
export class ActionRefusedError extends Error {
  override name = "ActionRefusedError"
  readonly action: string
  readonly decision: Refused

  /** `wording` defaults to the package's catalog in the app's language; pass `labels.refusal` to follow a layer's labels. */
  constructor(action: string, decision: Refused, wording: RefusalWording = packageWording) {
    super(`${sentenceOf(action, decision, wording)} [${tagOf(decision)}:${action}]`)
    this.action = action
    this.decision = decision
  }

  toJSON(): { action: string; decision: Refused; message: string } {
    return { action: this.action, decision: this.decision, message: this.message }
  }
}

export function unavailableError(action: string, why: string, wording?: RefusalWording) {
  return new ActionRefusedError(action, deniedDecision(why, { code: RefusalKind.unavailable }), wording)
}

export function refusedError(action: string, why?: string, wording?: RefusalWording, rule?: string) {
  return new ActionRefusedError(action, deniedDecision(why ?? "", { rule }), wording)
}

/** The error a run throws for `decision`. */
export function refusalError(action: string, decision: Refused, wording?: RefusalWording) {
  return new ActionRefusedError(action, decision, wording)
}

/** The error's sentence without its tag. */
export const refusalText = (error: ActionRefusedError) => error.message.replace(refusalTag, "")

export function failedError(action: string, why: string, cause?: unknown) {
  return new Error(`${action} failed: ${clause(why)}.`, { cause })
}

// Spec: Eskais UI's `ActionRefusedError` and App SDK's end their message in `[refused:<action>]` or
// `[unavailable:<action>]`, after the sentence in the app's language.
const refusalTag = /\s*\[([a-z-]+):([^\]\s]+)\]\s*$/u
// Spec: UI SDK's bridge words these failures itself (0.1.0-beta.25), and puts this before the error of a press.
const needsPerson = /^Needs a person: "(.*)"\./su
const declinedByPerson = /^The person said no to "(.*)"\./su
const blocked = /^The app refused (\S+) on /u
const pressFailed = /^Pressed "[^"]*"(?:, after opening \S+)?, and its action failed: /u

const textOf = (value: unknown) => (isString(value) ? value : undefined)

function fromMessage(message: string): Decision | undefined {
  const tag = refusalTag.exec(message)
  const code = tag?.[1]
  if (tag && (code === RefusalKind.refused || code === RefusalKind.unavailable))
    return deniedDecision(message.slice(0, tag.index).replace(pressFailed, ""), { code, rule: tag[2] })
  const person = needsPerson.exec(message)
  if (person) return approvalDecision([{ kind: Oversight.confirm, reason: person[1] ?? message }])
  const declined = declinedByPerson.exec(message)
  if (declined) return deniedDecision(declined[1] ?? message, { code: RefusalKind.declined })
  const refusedByAllow = blocked.exec(message)
  if (refusedByAllow) return deniedDecision(message, { rule: refusedByAllow[1] })
  return undefined
}

const forbidden = 403

function serverSentence(failure: Record<string, unknown>, body: unknown): string | undefined {
  const said = isRecord(failure.error) ? textOf(failure.error.serverMessage) : undefined
  if (said !== undefined || !isRecord(body)) return said
  return textOf(body.reason) ?? textOf(body.error)
}

/**
 * What a server's 403 decided: the `Decision` its body carries, else `denied` with the server's sentence (`reason`,
 * `message`, `detail` or `error`) or `notAllowed`, and `rule: "server"`. `undefined` for anything but a 403's
 * `ServiceFailure`: a 401 isn't a decision, the session ended.
 */
export function serverDecision(failure: unknown, notAllowed: string): Decision | undefined {
  if (!isRecord(failure) || failure.status !== forbidden) return undefined
  const body = isRecord(failure.error) ? failure.error.cause : undefined
  if (isDecision(body)) return body
  if (isRecord(body) && isDecision(body.decision)) return body.decision
  return deniedDecision(serverSentence(failure, body) ?? notAllowed, { rule: "server" })
}

/**
 * Reads a decision from what refused something: an `ActionRefusedError`, its JSON, a decision itself, a 403's
 * `ServiceFailure` or a body that carries one, an error caused by one, or an agent's failed step (`result.error`, its `message`, or the text). `undefined` for a failure that
 * isn't a refusal, like a label that names no component.
 */
export function decisionOf(value: unknown): Decision | undefined {
  if (value instanceof ActionRefusedError) return value.decision
  if (isDecision(value)) return value
  const fromServer = serverDecision(value, "")
  if (fromServer !== undefined) return fromServer
  const cause: unknown = value instanceof Error || isRecord(value) ? value.cause : undefined
  if (cause !== undefined) {
    const inner = decisionOf(cause)
    if (inner !== undefined) return inner
  }
  if (isRecord(value)) {
    if (isDecision(value.decision)) return value.decision
    if (value.allowed === false && isText(value.reason)) return deniedDecision(value.reason)
  }
  const message = textOf(value) ?? (isRecord(value) ? textOf(value.message) : undefined)
  return message === undefined ? undefined : fromMessage(message)
}

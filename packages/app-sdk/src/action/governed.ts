import { actionCall, actionFlights } from "./action-call.ts"
import { checkAction, type Action, type ActionRunOptions, type ActionTarget } from "./action.ts"
import { refuseProblems } from "./action-input.ts"
import { fingerprint, keptKey } from "./kept-keys.ts"
import type { Audit } from "../audit/audit.ts"
import { audited } from "../audit/audited.ts"
import { TargetKind, Concurrency, Idempotency } from "../core/constants.ts"
import { ActionRefusedError, isAllowed, unavailableError, type RefusalWording } from "../core/decision.ts"
import { refuseForbidden } from "../core/server-refusal.ts"
import { actionRefusalsEn } from "../i18n/catalog-en-parts.ts"
import { ownText } from "../i18n/current-locale.ts"
import { callerKey } from "../session/caller-key.ts"

const english = { refusals: actionRefusalsEn }

/** What a run adds to `ActionRunOptions`: the app's audit log. */
export type GovernedRunOptions<I = unknown> = ActionRunOptions & {
  audit?: Audit | undefined
  /** `false` skips the checks: a script or a seed. The input is still parsed, and the audit says so. */
  check?: boolean | undefined
  /** With the parsed input, once it's allowed: a change shown before the call, and how to put it back if it fails. */
  prepare?: ((input: I) => Promise<(() => void) | undefined>) | undefined
  /** How a refusal's message is worded, in the layer's language. */
  wording?: RefusalWording | undefined
  /** The sentence for a second call while a `block` action runs; the English catalog's by default. */
  alreadyRunning?: string | undefined
  /** Called when the call joins an identical one already going, whose outcome is the first caller's to tell. */
  joined?: (() => void) | undefined
}

/** The same call, for joining one already running: the action's rows by id and the input, when both are plain data. */
export function callPrint<T, I, R>(action: Action<T, I, R>, target: ActionTarget<T>, input: unknown) {
  const { resource } = action.options
  const rows = action.rowsOf(target)
  if (!resource || rows.length === 0) return fingerprint(target, input)
  return fingerprint([target.kind, rows.map((row) => resource.idKey(resource.idOf(row)))], input)
}

function idsOf<T, I, R>(action: Action<T, I, R>, target: ActionTarget<T>): string[] | undefined {
  const resource = action.options.resource
  if (!resource || target.kind === TargetKind.none || target.kind === TargetKind.query) return undefined
  return action.rowsOf(target).map((row) => resource.idKey(resource.idOf(row)))
}

async function governed<T, I, R>(
  action: Action<T, I, R>,
  target: ActionTarget<T>,
  input: unknown,
  { audit, check = true, prepare, wording, alreadyRunning: _, joined: _joined, ...run }: GovernedRunOptions<I>,
): Promise<R> {
  const parsed = await action.parseInput(action.sentInput(input, target, run.session))
  refuseProblems(action.problemsOf(parsed, target, run.session))
  const call = async () => {
    if (check) {
      const decision = checkAction(action, target, { session: run.session, notAllowed: run.notAllowed })
      if (!isAllowed(decision)) throw new ActionRefusedError(action.id, decision, wording)
    }
    const undo = await prepare?.(parsed)
    try {
      return await action[actionCall](target, parsed, run).catch(refuseForbidden(action.id, action.locale))
    } catch (error) {
      undo?.()
      throw error
    }
  }
  if (!audit) return call()
  const resource = action.options.resource?.key
  const ids = idsOf(action, target)
  return audited(
    audit,
    {
      session: run.session,
      operation: action.id,
      label: action.labelFor(target.kind === TargetKind.row ? target.row : undefined),
      ...(resource === undefined ? {} : { resource }),
      ...(ids === undefined ? {} : { ids }),
      input: parsed,
      ...(check ? {} : { unchecked: true }),
    },
    call,
  )
}

/**
 * The one way an action runs, for a person, an agent and a test alike: the input parsed by its schema (a field error
 * sends nothing), the checks with that input, the action's own call with its concurrency, a 403 as the server's
 * decision, a 202 as pending, and the audit entry. A second identical call while a `block` action runs gets the same
 * promise; any other is refused as `unavailable`. Both are per caller (`callerKey`): another person's run of the action is theirs.
 */
export function runGoverned<T, I, R, E extends string | number = never>(
  action: Action<T, I, R, E>,
  target: ActionTarget<T>,
  input?: unknown,
  options: GovernedRunOptions<I> = {},
): Promise<R> {
  const blocks = (action.options.concurrency ?? Concurrency.block) === Concurrency.block
  const keyed = action.options.idempotency === Idempotency.key && options.idempotencyKey === undefined
  const running = action[actionFlights]
  const caller = callerKey(options.session)
  const print = blocks || keyed ? callPrint(action, target, input) : undefined
  const current = blocks ? running.get(caller) : undefined
  if (current) {
    if (current.print !== undefined && current.print === print) {
      options.joined?.()
      return current.promise
    }
    const why = options.alreadyRunning ?? ownText(english, "refusals.alreadyRunning", undefined, action.locale)
    return Promise.reject(unavailableError(action.id, why, options.wording))
  }
  const kept = keyed ? keptKey(action, caller, print) : undefined
  const promise = governed(action, target, input, kept ? { ...options, idempotencyKey: kept.key } : options)
  if (kept) promise.then(kept.answered, () => undefined)
  if (!blocks) return promise
  const flight = { print, promise }
  running.set(caller, flight)
  const land = () => {
    if (running.get(caller) === flight) running.delete(caller)
  }
  promise.then(land, land)
  return promise
}

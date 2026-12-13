import type { ActionTarget, AnyAction } from "../action/action.ts"
import { ActionTargetKind, ServiceErrorKind } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { toServiceError } from "../core/errors.ts"
import { isRecord } from "../core/guards.ts"
import { refuse, type Allowed } from "../core/refusal.ts"
import { packageText } from "../i18n/app-locale.ts"
import type { Locale } from "../i18n/locale.ts"
import type { AnyResource } from "../resource/resource.ts"
import { actorsOf, ActorKind, type Actor } from "../session/actor.ts"
import type { Session } from "../session/session.ts"
import { callKey, rowsOf, stable } from "./approval-call.ts"
import type { Approval } from "./approval-store.ts"

const sameActor = (left: Actor, right: Actor) => left.kind === right.kind && left.id === right.id

/** Whether `session` is the one that asked: the same agent for the same person, or the same person alone. */
export function askedBy(approval: Approval, session: Session | undefined): boolean {
  const actors = actorsOf(session)
  return (
    actors.length === approval.requestedBy.length &&
    actors.every((actor, index) => sameActor(actor, approval.requestedBy[index]!))
  )
}

/** Only a person decides, never an agent nor a signed-out session. */
export function checkPerson(session: Session | undefined, locale?: Locale): Allowed {
  const [first] = actorsOf(session)
  return first?.kind === ActorKind.person ? true : refuse(packageText("governance.needsPerson", undefined, locale))
}

/** A person's own call, with no agent between, takes someone else's decision. */
export const isOwnCall = (approval: Approval, session: Session | undefined) =>
  approval.requestedBy[0]?.kind === ActorKind.person && askedBy(approval, session)

/** The stored call is still the one its key was made from, and the one the person read. */
export function isSameCall(approval: Approval, read: string | undefined): boolean {
  return callKey(approval) === approval.key && (read === undefined || read === approval.key)
}

const isEmbedded = (value: unknown) => isRecord(value) && !(value instanceof Date)

// Spec: a list may embed relations a single read leaves out, so only the fields both hold are compared.
function sameRecord(resource: AnyResource, asked: unknown, now: unknown): boolean {
  const version = resource.versionOf(now)
  if (version !== undefined) return stable(version) === stable(resource.versionOf(asked))
  if (!isRecord(asked) || !isRecord(now)) return stable(asked) === stable(now)
  return Object.keys(asked).every(
    (key) => !(key in now) || isEmbedded(asked[key]) || stable(asked[key]) === stable(now[key]),
  )
}

async function readAgain(resource: AnyResource, row: unknown, context: CallContext): Promise<unknown> {
  try {
    const found: unknown = await resource.service.get(resource.idOf(row), context)
    return found
  } catch (error) {
    if (toServiceError(error).kind === ServiceErrorKind.notFound) return undefined
    throw error
  }
}

/** The call's target with its records as they are now, or `undefined` when one is gone or isn't the one approved. */
export async function currentTarget(
  action: AnyAction,
  approval: Approval,
  context: CallContext,
): Promise<ActionTarget<unknown> | undefined> {
  const { target } = approval
  const resource = action.options.resource
  const asked = rowsOf(target)
  if (!resource || asked.length === 0) return target
  const rows = await Promise.all(asked.map((row) => readAgain(resource, row, context)))
  if (!rows.every((row, index) => row !== undefined && sameRecord(resource, asked[index], row))) return undefined
  return target.kind === ActionTargetKind.row
    ? { kind: ActionTargetKind.row, row: rows[0] }
    : { kind: ActionTargetKind.rows, rows }
}

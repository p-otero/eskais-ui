import type { ActionTarget } from "../action/action.ts"
import { ActionTargetKind, ResourceAction } from "../core/constants.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import { packageText } from "../i18n/app-locale.ts"
import type { Locale } from "../i18n/locale.ts"
import type { AnyResource } from "../resource/resource.ts"
import { actorName, type Actor } from "../session/actor.ts"
import type { ApprovalRequest, ApprovalRule, ApprovalSource } from "./approval.ts"

export const writes: readonly ResourceAction[] = [
  ResourceAction.create,
  ResourceAction.update,
  ResourceAction.remove,
  ResourceAction.restore,
]

export const day = 24 * 60 * 60 * 1000

export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`
  if (isRecord(value))
    return `{${Object.keys(value)
      .toSorted()
      .map((key) => `${JSON.stringify(key)}:${stable(value[key])}`)
      .join(",")}}`
  return JSON.stringify(value) ?? "null"
}

export function idsOf(target: ActionTarget<unknown>, resource: AnyResource | undefined): string[] {
  if (!resource) return []
  const rows =
    target.kind === ActionTargetKind.row ? [target.row] : target.kind === ActionTargetKind.rows ? target.rows : []
  return rows.map((row) => resource.idKey(resource.idOf(row)))
}

export function rowsOf(target: ActionTarget<unknown>): readonly unknown[] {
  if (target.kind === ActionTargetKind.row) return [target.row]
  if (target.kind === ActionTargetKind.rows) return target.rows
  return []
}

export const nobody = { signal: new AbortController().signal }

export function coversCall(rule: ApprovalRule, request: ApprovalRequest) {
  const named =
    rule.actions?.some((action) => (isString(action) ? action : action.id) === request.action) === true ||
    (rule.resource !== undefined &&
      request.operation !== undefined &&
      rule.resource.key === request.resource &&
      (rule.operations ?? writes).some((operation) => operation === request.operation))
  return named && (rule.when?.(request) ?? true)
}

/** Who asked, as one line: "Assistant for Ana Ruiz". */
export function requesterName(actors: readonly Actor[], locale?: Locale): string {
  const [first, ...rest] = actors
  if (first === undefined) return packageText("governance.someone", undefined, locale)
  return rest.reduce(
    (line, actor) => packageText("governance.onBehalf", { agent: line, person: actorName(actor) }, locale),
    actorName(first),
  )
}

export function isApprovalSource(value: unknown): value is ApprovalSource {
  return isRecord(value) && isString(value.id) && isFunction(value.decide) && isFunction(value.list)
}

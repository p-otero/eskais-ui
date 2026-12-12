import type { ActionTarget } from "../action/action.ts"
import { ActionTargetKind } from "../core/constants.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import { packageText } from "../i18n/app-locale.ts"
import type { Locale } from "../i18n/locale.ts"
import type { AnyResource } from "../resource/resource.ts"
import { actorName, type Actor } from "../session/actor.ts"
import type { ApprovalRequest, ApprovalRule, ApprovalSource } from "./approval.ts"
import type { Approval } from "./approval-store.ts"

export const day = 24 * 60 * 60 * 1000

/** One text per value, the same before and after a store keeps it as JSON: sorted keys, no `undefined` ones. */
export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`
  if (value instanceof Date) return JSON.stringify(value)
  if (typeof Blob !== "undefined" && value instanceof Blob)
    return stable([value.type, value.size, "name" in value ? value.name : null])
  if (isRecord(value))
    return `{${Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .toSorted()
      .map((key) => `${JSON.stringify(key)}:${stable(value[key])}`)
      .join(",")}}`
  return JSON.stringify(value) ?? "null"
}

/** The fingerprint of a call: the same action on the same rows with the same input, by the same actors and tenant. */
export function callKey(call: Pick<Approval, "action" | "tenant" | "ids" | "input" | "requestedBy">): string {
  return stable([
    call.action,
    call.tenant ?? null,
    call.ids,
    call.input ?? null,
    call.requestedBy.map((actor) => `${actor.kind}:${actor.id}`),
  ])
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

export const namesAction = (rule: ApprovalRule, id: string) =>
  rule.actions.some((action) => (isString(action) ? action : action.id) === id)

export function coversCall(rule: ApprovalRule, request: ApprovalRequest) {
  return namesAction(rule, request.action) && (rule.when?.(request) ?? true)
}

export function isApprovalSource(value: unknown): value is ApprovalSource {
  return isRecord(value) && isString(value.id) && isFunction(value.decide) && isFunction(value.list)
}

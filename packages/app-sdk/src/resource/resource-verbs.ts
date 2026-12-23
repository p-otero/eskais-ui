import { askCan } from "../action/action-can.ts"
import { ResourceAction } from "../core/constants.ts"
import { combine, deniedDecision, toDecision } from "../core/decision.ts"
import { notAllowedIn } from "../core/server-refusal.ts"
import { resourceRefusalsEn } from "../i18n/catalog-en-parts.ts"
import { ownText } from "../i18n/current-locale.ts"
import type { Locale } from "../i18n/locale.ts"
import { canContextOf, canDecision, Hidden, withheldDecision } from "../permissions/permissions.ts"
import type { Resource, ResourceOptions } from "./resource-types.ts"

const english = { refusals: resourceRefusalsEn }

const writes = new Set<string>([
  ResourceAction.create,
  ResourceAction.update,
  ResourceAction.remove,
  ResourceAction.restore,
  ResourceAction.import,
])

/** What a session sees (`visibleFor`) and may do (`checkIn`, worded in a language) with a resource's verbs. */
export function resourceVerbs<T, Id, F, Key extends string>(
  options: ResourceOptions<T, Id, F, Key>,
  softDelete: boolean,
) {
  const serviceWrites = (action: string) =>
    (action !== ResourceAction.create || options.service.create !== undefined) &&
    (action !== ResourceAction.update || options.service.update !== undefined) &&
    (action !== ResourceAction.remove || options.service.remove !== undefined)
  const canWrite = (action: ResourceAction) =>
    !writes.has(action) || (options.service.capabilities.readOnly !== true && serviceWrites(action))
  const visibleFor: Resource<T, Id, F>["visibleFor"] = (action, row, { session } = {}) => {
    if (!canWrite(action)) return false
    if (action === ResourceAction.restore && !softDelete) return false
    if (action === ResourceAction.history && options.audit?.history === undefined) return false
    const can = options.can
    if (can === undefined) return true
    const answer = askCan<T>(
      (context) => can({ ...context, verb: action, row }),
      session,
      row,
      `${options.key}.${action}`,
    )
    return answer !== Hidden
  }
  const checkIn =
    (locale: Locale | undefined): Resource<T, Id, F>["check"] =>
    (action, row, { session, notAllowed = "" } = {}) => {
      if (!canWrite(action)) return deniedDecision(ownText(english, "refusals.readOnly", undefined, locale))
      if (action === ResourceAction.restore && !softDelete)
        return deniedDecision(ownText(english, "refusals.noSoftDelete", undefined, locale))
      if (action === ResourceAction.history && options.audit?.history === undefined)
        return deniedDecision(ownText(english, "refusals.noHistory", undefined, locale))
      const withheld = withheldDecision(session, locale)
      if (withheld !== undefined) return withheld
      const answer = options.can?.({
        verb: action,
        row,
        ...canContextOf(session),
      })
      const refusal = notAllowed === "" ? notAllowedIn(locale) : notAllowed
      const own = canDecision(answer, { notAllowed: refusal, locale, rule: `${options.key}:can`, hidden: refusal })
      const attenuated = session?.attenuation?.(action) ?? true
      return attenuated === true ? own : combine(own, toDecision(attenuated, refusal))
    }
  return { visibleFor, checkIn }
}

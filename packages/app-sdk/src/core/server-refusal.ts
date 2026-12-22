import { notAllowedEn } from "../i18n/catalog-en-parts.ts"
import { ownText } from "../i18n/current-locale.ts"
import type { Locale } from "../i18n/locale.ts"
import { DecisionKind } from "./constants.ts"
import { ActionRefusedError, serverDecision } from "./decision.ts"

const english = { notAllowed: notAllowedEn }
const fromServer = new WeakSet<object>()

/** Whether `failure` is a 403 the server answered, as `refuseForbidden` rejects with it. */
export const isServerRefusal = (failure: unknown) => failure instanceof ActionRefusedError && fromServer.has(failure)

/** The app's "not allowed" sentence in `locale`. */
export const notAllowedIn = (locale: Locale | undefined) => ownText(english, "notAllowed", undefined, locale)

/** Rejects with `failure`, or with an `ActionRefusedError` for `action` when it is a 403: the server's decision. */
export function refuseForbidden(action: string, locale: Locale | undefined) {
  return (failure: unknown): never => {
    const decision = serverDecision(failure, notAllowedIn(locale))
    if (decision === undefined || decision.kind === DecisionKind.allowed) throw failure
    const refused = new ActionRefusedError(action, decision)
    fromServer.add(refused)
    throw refused
  }
}

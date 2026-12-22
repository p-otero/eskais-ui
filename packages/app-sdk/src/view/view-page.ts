import { allowedDecision, type Decision, deniedDecision } from "../core/decision.ts"
import { refusalsEn } from "../i18n/catalog-en-parts.ts"
import { ownText } from "../i18n/current-locale.ts"

const english = { refusals: refusalsEn }

export function checkPage(page: number, pageCount?: number): Decision {
  if (!Number.isInteger(page) || page < 1) return deniedDecision(ownText(english, "refusals.firstPage"))
  if (pageCount !== undefined && page > pageCount)
    return deniedDecision(ownText(english, "refusals.pageCount", { count: pageCount }))
  return allowedDecision()
}

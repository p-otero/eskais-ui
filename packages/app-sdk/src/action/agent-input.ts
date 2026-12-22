import type { AskedFor } from "./action-input.ts"
import type { AnyAction } from "./action.ts"
import { actionFields } from "./action-fields.ts"
import { ServiceErrorKind } from "../core/constants.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isRecord } from "../core/guards.ts"
import { askedValues } from "../field/asked-values.ts"
import { dataLabelsOf } from "../i18n/labels.ts"
import type { Locale } from "../i18n/locale.ts"
import { amountsSchema, storedValues } from "../resource/amounts.ts"
import { issueText } from "../resource/form-schema.ts"
import { validate } from "../resource/standard-schema.ts"

const invalidInput = ({ id }: AnyAction, why: string) =>
  new ServiceFailure(serviceError(ServiceErrorKind.validation, `${id} isn't valid: ${why}`))

/**
 * What an agent gives an action as `run` takes it: its amounts in minor units stored (12.34 as 1234), without what its
 * rules hide. Throws why for one that hides, lacks or can't hold a value.
 */
export async function agentInput(
  action: AnyAction,
  given: unknown,
  { row, session, locale }: AskedFor & { readonly locale: Locale },
): Promise<unknown> {
  if (!isRecord(given)) return given
  const fields = actionFields(action, { row, session })
  const asked = askedValues(fields, given, { row, session, record: row })
  const isWhole = !fields.some((field) => field.transient === true)
  if (isWhole && asked.refused.length + asked.missing.length > 0) {
    const { refusals, issues } = dataLabelsOf(locale)
    const required = issues({ code: "required", params: {} }) ?? ""
    const problems = [
      ...asked.refused.map((path) => `${path}: ${refusals.fieldHidden}`),
      ...asked.missing.map((path) => `${path}: ${required}`),
    ]
    throw invalidInput(action, problems.join("; "))
  }
  const stored = storedValues(fields, isWhole ? asked.values : given)
  const { issues } = await validate(amountsSchema(undefined, fields, { locale: action.locale }), stored)
  if (issues !== undefined) throw invalidInput(action, issueText(issues))
  return stored
}

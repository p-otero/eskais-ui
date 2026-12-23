import { ruleIssue, withoutTransientSchema } from "../forms/field-checks.ts"
import type { Locale } from "../i18n/locale.ts"
import { amountsSchema } from "../resource/amounts.ts"
import { askedSchema } from "../resource/form-schema.ts"
import type { ResolvedField } from "../resource/resource-types.ts"
import type { StandardSchema } from "../resource/standard-schema.ts"
import type { AnyAction } from "./action.ts"
import { submittedForm, type AskedFor } from "./action-input.ts"

type Values = Record<string, unknown>

/**
 * What a form for `action` checks before it runs, with `fields` as it shows them: the input, its amounts, what each rule
 * hides or asks for, the fields' own `validate` and the action's `check`. `undefined` for an action that asks nothing.
 */
export function actionFormSchema(
  { options }: AnyAction,
  fields: readonly ResolvedField<Values>[],
  { row, session, locale }: AskedFor & { readonly locale: Locale },
): StandardSchema<Values, Values> | undefined {
  const { input, resource } = options
  if (input === undefined) return undefined
  const labelOf = (path: string) => fields.find(({ key }) => key === path)?.label ?? resource?.fieldLabel(path)
  const amounts = amountsSchema(withoutTransientSchema(input, fields), fields, { record: row, labelOf, locale })
  const asked = askedSchema(amounts, fields, { asked: { row, session, record: row }, locale })["~standard"]
  type Result = Awaited<ReturnType<typeof asked.validate>>
  const ruled = (result: Result, given: unknown): Result => {
    if (result.issues !== undefined) return result
    const { checked } = submittedForm(options, { fields, input: given, row, session }, locale)
    const issues = Object.entries(checked).map(([path, message]) => ruleIssue(path.split("."), message))
    return issues.length === 0 ? result : { issues }
  }
  return {
    "~standard": {
      ...asked,
      validate(given) {
        const result = asked.validate(given)
        return result instanceof Promise ? result.then((settled) => ruled(settled, given)) : ruled(result, given)
      },
    },
  }
}

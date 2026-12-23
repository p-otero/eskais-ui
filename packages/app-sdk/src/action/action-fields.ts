import { ActionScope } from "../core/constants.ts"
import { isFunction, isRecord } from "../core/guards.ts"
import type { Locale } from "../i18n/locale.ts"
import type { Amount } from "../money/amount.ts"
import type { ResolvedField } from "../resource/resource-types.ts"
import { showsTo } from "../permissions/permissions.ts"
import type { Session } from "../session/session.ts"
import type { ActionDefaults, ActionResource, AnyActionHidden } from "./action-options.ts"
import { Stage } from "../field/field-constants.ts"
import type { Fields } from "../field/field.ts"
import { resolvedFields } from "../field/field-form.ts"
import { actionPlace } from "./action-input.ts"

type Values = Record<string, unknown>

/** What an action field's `hidden` is asked besides the form's values. */
export type ActionFieldContext<T> = { row: T | undefined; session: Session | undefined }

type FieldSource<T> = {
  readonly id: string
  readonly locale: Locale | undefined
  readonly options: {
    readonly inputFields?: Fields | undefined
    readonly hidden?: AnyActionHidden | undefined
    readonly resource?: ActionResource<T> | undefined
  }
}

const noContext = { row: undefined, session: undefined }

/** What an action's form opens with, for `context`'s row and session: its `defaults`. */
export function actionDefaults<T>(
  action: {
    readonly options: { readonly defaults?: ActionDefaults<T> | undefined; readonly scope?: unknown }
  },
  context: ActionFieldContext<T> = noContext,
): Readonly<Record<string, unknown>> {
  const { defaults, scope } = action.options
  // Spec: a row action's function reads its row, so it's not asked before there is one.
  if (isFunction(defaults) && context.row === undefined && scope === ActionScope.row) return {}
  return (isFunction(defaults) ? defaults(context.row, context.session) : defaults) ?? {}
}

function amountOn(money: Amount, row: unknown): Amount {
  const { currency, minorUnits } = money
  const asked = isFunction(currency)
    ? (values: unknown, record: unknown = values) => {
        const base = isRecord(row) && isRecord(record) ? { ...row, ...record } : record
        return currency(values === record ? base : values, base)
      }
    : currency
  return { ...(asked === undefined ? {} : { currency: asked }), ...(minorUnits === true ? { minorUnits } : {}) }
}

/**
 * An action's form fields: its `input`'s, but those the session may not see. A field's `hidden` is asked with
 * `context`: the row the form acts on and the session.
 */
export function actionFields<T>(
  { id, locale, options }: FieldSource<T>,
  context: ActionFieldContext<T> = noContext,
): ResolvedField<Values>[] {
  if (options.inputFields === undefined) return []
  const texts = { locale, ...actionPlace(id, options.resource?.key) }
  const seen = resolvedFields(options.inputFields, Stage.create, texts).filter((field) =>
    showsTo(field.can, context.session),
  )
  return seen.map((field) => {
    const hidden = options.hidden?.[field.key]
    return {
      ...field,
      ...(field.currency === undefined ? {} : amountOn(field, context.row)),
      ...(hidden === undefined ? {} : { ruled: true, hidden: (values: Partial<Values>) => hidden(values, context) }),
    }
  })
}

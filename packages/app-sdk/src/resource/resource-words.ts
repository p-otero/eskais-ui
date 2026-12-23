import { isFunction } from "../core/guards.ts"
import { isAction } from "../action/is-action.ts"
import { assumeType } from "../core/assume.ts"
import type { DefinedWords } from "../field/defined-words.ts"
import type { FieldTexts } from "../field/field-words.ts"
import type { Fields } from "../field/field.ts"
import { shownRecord } from "./amounts.ts"
import { inlineRows } from "./inline-rows.ts"
import type { Relations } from "./relations.ts"
import { resolveDetail } from "./resolve-detail.ts"
import { resourceFormTexts } from "./resource-form-texts.ts"
import { resourcePlace } from "./resource-place.ts"
import { summaryIn } from "./resource-summary.ts"
import type { ResourceTexts } from "./resource-texts.ts"
import type { AnyResource, ResourceOptions } from "./resource-types.ts"

type WordsContext<T, Id, F, Key extends string> = {
  options: ResourceOptions<T, Id, F, Key>
  relations: Relations
  /** The record's own, whose currency an inline row's amount can take. */
  fields: Fields
  defined: (texts: FieldTexts) => DefinedWords<T>
  title: (row: T) => string
}

/** A resource's words, columns, fields and filters in the language of its `texts`. */
export function resourceWords<T, Id, F, Key extends string>({
  options,
  relations,
  fields,
  defined,
  title,
}: WordsContext<T, Id, F, Key>) {
  return function words(texts: ResourceTexts) {
    const label = (count = 1) => texts.text(count === 1 ? options.label.one : options.label.other) ?? options.key

    // Workaround: the list's type is the `actions` option's, which `defineResource` reads; each entry keeps its type here.
    const actions = assumeType<AnyResource["actions"]>(() => {
      const declared = isFunction(options.actions) ? options.actions() : (options.actions ?? [])
      return declared.map((entry) => (isAction(entry) ? entry.in(texts.locale) : entry))
    })

    const place = resourcePlace(options.key)
    const fieldTexts = { locale: texts.locale, ...place }
    const own = defined(fieldTexts)
    const shown: DefinedWords<T> = {
      ...own,
      formFields: (stage) => [...own.formFields(stage), ...inlineRows<T>(relations, { texts, fieldTexts, fields })],
    }
    const amounts = { ...shown, relations }
    const formTexts = resourceFormTexts(options.form, options.messages, texts, title, (row) =>
      shownRecord(amounts, row),
    )

    return {
      gender: texts.own("gender"),
      label,
      createLabel: texts.own("create"),
      ...formTexts,
      heading: (row: T) => texts.text(options.heading?.(row)) ?? title(row),
      ...shown,
      summary: summaryIn(options.summary, texts, { ...place, ...shown }),
      detail: resolveDetail(options.detail ?? {}, texts),
      actions,
    }
  }
}

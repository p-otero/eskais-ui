import { isAction, type AnyAction, type Resource, type ResourceAction, type Session } from "@eskais/app-sdk"
import type { ReactNode } from "react"

/** An action with its form's own parts: the input fields to show, or fields of its own as `FormField`s. */
type ActionWithForm = {
  action: AnyAction
  /** The input fields to show, by key: all of them by default. */
  fields?: readonly string[]
  /** Fields of its own instead of the input's, as `FormField`s. */
  form?: ReactNode
  /** What the form opens with, over the action's own `defaults`. */
  defaults?: Readonly<Record<string, unknown>>
}

/** What a list of actions takes: an action, or one with its form. */
type ActionEntry = AnyAction | ActionWithForm

function actionOf(entry: ActionEntry): AnyAction {
  return isAction(entry) ? entry : entry.action
}

/** The form parts of an entry, as `ResourceActionButton` takes them. */
function formOf(entry: ActionEntry): Pick<ActionWithForm, "fields" | "form" | "defaults"> {
  if (isAction(entry)) return {}
  return {
    ...(entry.fields === undefined ? {} : { fields: entry.fields }),
    ...(entry.form === undefined ? {} : { form: entry.form }),
    ...(entry.defaults === undefined ? {} : { defaults: entry.defaults }),
  }
}

/** Whether the session may do `action` on the resource's records, or on one of `rows` where the rule needs the record. */
function allowedOnRows<T, Id, F>(
  resource: Resource<T, Id, F>,
  action: ResourceAction,
  rows: readonly T[],
  session: Session | undefined,
) {
  return [undefined, ...rows].some((row) => resource.check(action, row, { session }) === true)
}

export { actionOf, allowedOnRows, formOf }
export type { ActionEntry, ActionWithForm }

import { ListHistory } from "../core/constants.ts"
import type { ViewState } from "./view-types.ts"
import { same } from "./view-url.ts"

/**
 * Which changes of a list Back undoes: `undoable(from, to)` is a step of its own in the browser's history, and
 * `settling(change)` makes one that isn't.
 */
export function viewHistory<F>(history: ListHistory = ListHistory.push) {
  // Spec: Back undoes what a person did to the list. What the view does on its own (reading the URL, stored columns, the
  // default view) corrects the entry it's on, or Back would land where the view moves on again.
  let settled = false
  return {
    settling(change: () => unknown) {
      settled = true
      change()
      settled = false
    },
    undoable(from: ViewState<F>, to: ViewState<F>) {
      if (settled || history !== ListHistory.push) return false
      // Spec: typing in the search and choosing columns aren't steps to go back over.
      const searched = from.search !== to.search
      return (
        !same(from.filter, to.filter) ||
        !same(from.sort, to.sort) ||
        from.size !== to.size ||
        from.scope !== to.scope ||
        from.view !== to.view ||
        (from.page !== to.page && !searched)
      )
    },
  }
}

import { useSyncExternalStore } from "react"

import { useDataLayer } from "../data-layer.tsx"
import type { FeedbackNotice } from "../feedback.ts"

/**
 * The page's notices, for a part that shows them (Eskais UI's `FeedbackRegion`): an action's failure whose place is
 * `FeedbackPlace.page`, and its toasts while the `DataLayer` has no `notify`.
 */
export function useFeedback(): readonly FeedbackNotice[] {
  const { feedback } = useDataLayer()
  return useSyncExternalStore(feedback.subscribe, feedback.get, feedback.get)
}

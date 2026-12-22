import { useMemo } from "react"

import { actionTargetOf, type ActionOn } from "../../action/action-on.ts"
import type { ActionTarget } from "../../action/action.ts"

/** The target for `on`, the same object while `on` is: nothing given is no target. */
export function useOnTarget<T>(on: ActionOn<T>): ActionTarget<T> | undefined {
  return useMemo(() => (on === undefined ? undefined : actionTargetOf(on)), [on])
}

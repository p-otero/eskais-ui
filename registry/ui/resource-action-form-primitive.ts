import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type UnavailableWording } from "@/lib/action-refusal"
import { isRecord } from "@/lib/narrow"

type ActionFormHandle = {
  refusal?: UnavailableWording | undefined
  /** Why the form can't submit now (the action isn't allowed, or it's running), or nothing. */
  gate(): string | undefined
  /** Why there's nothing to retry, or nothing. */
  retryGate(): string | undefined
  /** Settles with the success or partial sentence; rejects with the errors, saying why. */
  submit(values: Readonly<Record<string, unknown>>): Promise<string | undefined>
  retry(): Promise<string | undefined>
}

const notReady = "isn't available: the form isn't ready"

// Security: the agent bridge passes arguments unchecked; `submit` takes a record of values or nothing.
const actionForm = definePrimitive({
  name: "action-form",
  options: { handle: "value" },
  state: (_options: { handle?: ActionFormHandle }) => ({}),
  api: (context) => ({
    /** Fills the form with `values` (over what it holds) and submits it; a failure fails the step with why. */
    submit(values?: unknown) {
      const handle = context.options().handle
      if (!handle) return unavailable("submit", notReady)
      if (values !== undefined && !isRecord(values))
        return unavailable("submit", "isn't available: the values are a record of field names")
      const why = handle.gate()
      if (why !== undefined) return unavailableBecause("submit", why, handle.refusal)
      return handle.submit(values ?? {})
    },
    /** Sends the last values again after a partial answer, with its retry. */
    retry() {
      const handle = context.options().handle
      if (!handle) return unavailable("retry", notReady)
      const why = handle.gate() ?? handle.retryGate()
      if (why !== undefined) return unavailableBecause("retry", why, handle.refusal)
      return handle.retry()
    },
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["submit", "retry"] },
})

export { actionForm }
export type { ActionFormHandle }

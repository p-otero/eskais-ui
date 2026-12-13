import { definePrimitive } from "@ui-sdk/core"

import { unavailable } from "@/lib/action-refusal"

type ResourceFlowHandle = {
  next(): Promise<unknown>
  back(): unknown
  goTo(step: unknown): Promise<unknown>
  complete(): Promise<unknown>
}

const notReady = "isn't available: the flow isn't ready"

// Security: the agent bridge passes arguments unchecked; `goTo` takes only a step id the flow declares.
const resourceFlow = definePrimitive({
  name: "flow",
  options: { handle: "value", flowId: "string" },
  state: (options: { handle?: ResourceFlowHandle; flowId?: string }) => ({ id: options.flowId ?? "" }),
  sync: (options) => ({ id: options.flowId ?? "" }),
  api: (context) => {
    const call = <Result>(action: string, run: (handle: ResourceFlowHandle) => Result) => {
      const handle = context.options().handle
      if (!handle) return unavailable(action, notReady)
      return run(handle)
    }
    return {
      next: () => call("next", (handle) => handle.next()),
      back: () => call("back", (handle) => handle.back()),
      goTo: (step?: unknown) => call("goTo", (handle) => handle.goTo(step)),
      complete: () => call("complete", (handle) => handle.complete()),
    }
  },
  slots: (slot) => ({ root: slot({ role: "group", attrs: (state) => ({ "data-flow": state.id }) }) }),
  agent: { actions: ["next", "back", "goTo", "complete"] },
})

export { resourceFlow }
export type { ResourceFlowHandle }

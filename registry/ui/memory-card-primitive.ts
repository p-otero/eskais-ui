import { definePrimitive } from "@ui-sdk/core"

type MemoryCardOptions = {
  /** What an agent reads: the text, its review status, whether it's paused, its source and quote. */
  description?: readonly { value: string; label: string }[]
}

/**
 * A memory for agents to read. Its controls are buttons: pausing and rejecting are an agent's to press, and every
 * other one waits for a person through `data-agent-confirm`.
 */
const memoryCard = definePrimitive({
  name: "memory-card",
  options: { description: "value" },
  state: (_options: MemoryCardOptions) => ({}),
  api: (context) => ({ describe: () => [...(context.options().description ?? [])] }),
  slots: (slot) => ({ root: slot({ role: "article" }) }),
  agent: { actions: [], items: (api) => api.describe() },
})

export { memoryCard }
export type { MemoryCardOptions }

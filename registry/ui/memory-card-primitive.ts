import { definePrimitive } from "@ui-sdk/core"

/** `proposed`: offered for the general memory, to accept or reject; `unreviewed` and `reviewed`: in it. */
export const MemoryStatus = { proposed: "proposed", unreviewed: "unreviewed", reviewed: "reviewed" } as const
export type MemoryStatus = (typeof MemoryStatus)[keyof typeof MemoryStatus]

/** The action a card is running, whose button shows as loading; `null` while none is. */
export const MemoryCardBusy = {
  edit: "edit",
  accept: "accept",
  reject: "reject",
  markReviewed: "markReviewed",
  pause: "pause",
  resume: "resume",
} as const
export type MemoryCardBusy = (typeof MemoryCardBusy)[keyof typeof MemoryCardBusy] | null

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

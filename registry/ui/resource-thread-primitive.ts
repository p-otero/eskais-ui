import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type UnavailableWording } from "@/lib/action-refusal"

type ResourceThreadHandle = {
  /** `labels.refusal`: the refusal's sentence in the reader's language. */
  refusal?: UnavailableWording
  /** Why the conversation can't be used now (refused, still loading), in the app's language, or nothing. */
  gate(): string | undefined
  /** Why there's nothing earlier to read, or nothing. */
  refuseMore(): string | undefined
  loadMore(): void
  /** Why `kind` can't be posted now (refused, not offered, a post on its way, an empty text), or nothing. */
  refusePost(kind: string, text: string): string | undefined
  /** Posts `text` as `kind`; rejects with the server's reason in words. */
  post(kind: string, text: string): Promise<unknown>
  /** Oldest first: each message's id, and its author, kind and text in words. */
  messages(): readonly { value: string; label: string }[]
}

// Security: the agent bridge passes arguments unchecked; a post takes only a string, as the composer would.
const resourceThread = definePrimitive({
  name: "resource-thread",
  options: { handle: "value" },
  state: (_options: { handle?: ResourceThreadHandle }) => ({}),
  api: (context) => {
    const ready = (action: string) => {
      const handle = context.options().handle
      if (!handle) return unavailable(action, "isn't available")
      const why = handle.gate()
      if (why !== undefined) return unavailableBecause(action, why, handle.refusal)
      return handle
    }
    const post = (kind: string, text: unknown) => {
      const handle = ready(kind)
      const body = typeof text === "string" ? text : ""
      const why = handle.refusePost(kind, body)
      if (why !== undefined) return unavailableBecause(kind, why, handle.refusal)
      return handle.post(kind, body).then(() => true)
    }
    return {
      loadMore() {
        const handle = ready("loadMore")
        const why = handle.refuseMore()
        if (why !== undefined) return unavailableBecause("loadMore", why, handle.refusal)
        handle.loadMore()
        return true
      },
      reply: (text?: unknown) => post("reply", text),
      note: (text?: unknown) => post("note", text),
      items: () => context.options().handle?.messages() ?? [],
    }
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["reply", "note", "loadMore"], items: (api) => api.items() },
})

export { resourceThread }
export type { ResourceThreadHandle }

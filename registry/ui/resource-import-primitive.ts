import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type UnavailableWording } from "@/lib/action-refusal"

type ResourceImportHandle = {
  /** `labels.refusal`: the refusal's sentence in the reader's language. */
  refusal?: UnavailableWording
  /** Why the session can't import now, or nothing. */
  gate(): string | undefined
  import(args: unknown): Promise<unknown>
}

// Security: the agent bridge passes arguments unchecked; the handle checks every row with the resource's schema.
const resourceImport = definePrimitive({
  name: "resource-import",
  options: { handle: "value", outcome: "value" },
  // Spec: the bridge doesn't wait for an import, so an agent reads how its last one went here, as `value`.
  state: ({ outcome }: { handle?: ResourceImportHandle; outcome?: string }) => ({ value: outcome }),
  api: (context) => {
    context.onOptions(({ outcome }) => {
      context.store.set({ value: outcome })
    })
    return {
      import(args?: unknown) {
        const handle = context.options().handle
        if (!handle) return unavailable("import", "isn't available: the import isn't ready")
        const why = handle.gate()
        if (why !== undefined) return unavailableBecause("import", why, handle.refusal)
        return handle.import(args)
      },
    }
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["import"] },
})

export { resourceImport }
export type { ResourceImportHandle }

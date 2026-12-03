import { definePrimitive } from "@ui-sdk/core"

import { unavailable } from "@/lib/action-refusal"

type ResourceImportHandle = {
  /** Why the session can't import now, or nothing. */
  gate(): string | undefined
  import(args: unknown): Promise<unknown>
}

const sentence = (why: string) => why.trim().replace(/[.!?…]\s*$/u, "")

// Security: the agent bridge passes arguments unchecked; the handle checks every row with the resource's schema.
const resourceImport = definePrimitive({
  name: "resource-import",
  options: { handle: "value" },
  state: (_options: { handle?: ResourceImportHandle }) => ({}),
  api: (context) => ({
    import(args?: unknown) {
      const handle = context.options().handle
      if (!handle) return unavailable("import", "isn't available: the import isn't ready")
      const why = handle.gate()
      if (why !== undefined) return unavailable("import", `isn't available: ${sentence(why)}`)
      return handle.import(args)
    },
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["import"] },
})

export { resourceImport }
export type { ResourceImportHandle }

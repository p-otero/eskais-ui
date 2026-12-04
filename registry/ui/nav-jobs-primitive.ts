import { definePrimitive } from "@ui-sdk/core"

import { unavailable } from "@/lib/action-refusal"

type NavJobsHandle = {
  /** Every run on show, by key, with its job's label. */
  runs(): readonly { value: string; label: string }[]
  /** Why `run` (a key or a label) can't be cancelled now, or nothing. */
  refuseCancel(run: unknown): string | undefined
  cancel(run: unknown): Promise<void>
  /** Why `run` can't be dismissed (it's still going), or nothing. */
  refuseDismiss(run: unknown): string | undefined
  dismiss(run: unknown): void
}

const sentence = (why: string) => why.trim().replace(/[.!?…]\s*$/u, "")

// Security: the agent bridge passes arguments unchecked; the handle only acts on a run it shows, by key or label.
const navJobs = definePrimitive({
  name: "nav-jobs",
  options: { handle: "value" },
  state: (_options: { handle?: NavJobsHandle }) => ({}),
  api: (context) => {
    const handleFor = (action: string) => {
      const handle = context.options().handle
      if (!handle) return unavailable(action, "isn't available: the jobs aren't ready")
      return handle
    }
    return {
      cancel(run?: unknown) {
        const handle = handleFor("cancel")
        const why = handle.refuseCancel(run)
        if (why !== undefined) return unavailable("cancel", `isn't available: ${sentence(why)}`)
        return handle.cancel(run)
      },
      dismiss(run?: unknown) {
        const handle = handleFor("dismiss")
        const why = handle.refuseDismiss(run)
        if (why !== undefined) return unavailable("dismiss", `isn't available: ${sentence(why)}`)
        handle.dismiss(run)
        return true
      },
      runs: () => context.options().handle?.runs() ?? [],
    }
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["cancel", "dismiss"], items: (api) => api.runs() },
})

export { navJobs }
export type { NavJobsHandle }

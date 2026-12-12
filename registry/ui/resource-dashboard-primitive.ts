import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type UnavailableWording } from "@/lib/action-refusal"

type ResourceDashboardHandle = {
  refusal?: UnavailableWording | undefined
  /** Why the metric can't be read now (refused, failed, loading), or `undefined`; throws the refusal of an unknown one. */
  check(metric: unknown): string | undefined
  value(metric: unknown): unknown
  /** Why the metric's list can't open: refused, or unknown. */
  checkOpen(metric: unknown): string | undefined
  open(metric: unknown): void
  items(): readonly { value: string; label: string }[]
}

const notReady = "isn't available: the dashboard isn't ready"

// Security: the agent bridge passes arguments unchecked; the handle finds the metric by id or label among the tiles
// the session may read.
const resourceDashboard = definePrimitive({
  name: "resource-dashboard",
  options: { handle: "value" },
  state: (_options: { handle?: ResourceDashboardHandle }) => ({}),
  api: (context) => {
    const handle = () => context.options().handle
    return {
      /** A metric's value (id or label): the number, as it reads, the previous period's, the change and the target. */
      value(metric?: unknown) {
        const current = handle()
        if (!current) return unavailable("value", notReady)
        const refused = current.check(metric)
        if (refused !== undefined) return unavailableBecause("value", refused, current.refusal)
        return current.value(metric)
      },
      /** Opens the list the metric counts, filtered as it counts. */
      open(metric?: unknown) {
        const current = handle()
        if (!current) return unavailable("open", notReady)
        const refused = current.checkOpen(metric)
        if (refused !== undefined) return unavailableBecause("open", refused, current.refusal)
        current.open(metric)
        return true
      },
      items: () => handle()?.items() ?? [],
    }
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["value", "open"], items: (api) => api.items() },
})

export { resourceDashboard }
export type { ResourceDashboardHandle }

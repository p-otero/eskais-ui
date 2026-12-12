import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type UnavailableWording } from "@/lib/action-refusal"

type TenantItem = { value: string; label: string; active: boolean; role?: string }

type ActionCall = { reason?: string; event?: Event | undefined }

type NavTenantSwitcherHandle = {
  /** `labels.refusal`: the refusal's sentence in the reader's language. */
  refusal?: UnavailableWording
  /** The user's tenants, the active one marked. */
  tenants(): readonly TenantItem[]
  /** Why `tenant` (an id or a name) can't be switched to now, or nothing. */
  refuse(tenant: unknown): string | undefined
  switch(tenant: unknown): void
  /** Why the user can't create a tenant now, or nothing. */
  refuseCreate(): string | undefined
  create(name: string): void
}

// Security: the agent bridge passes arguments unchecked; the handle only switches to one of the user's own tenants.
const navTenantSwitcher = definePrimitive({
  name: "nav-tenant-switcher",
  options: { handle: "value", active: "value" },
  state: (options: { handle?: NavTenantSwitcherHandle; active?: string | null }) => ({
    active: options.active ?? null,
  }),
  sync: (options) => ({ active: options.active ?? null }),
  api: (context) => ({
    tenants: () => context.options().handle?.tenants() ?? [],
    switch(tenant?: unknown, call?: ActionCall) {
      const handle = context.options().handle
      if (!handle) return unavailable("switch", "isn't available: the tenants aren't ready", call)
      const why = handle.refuse(tenant)
      if (why !== undefined) return unavailableBecause("switch", why, handle.refusal, call)
      handle.switch(tenant)
      return true
    },
    create(name?: unknown, call?: ActionCall) {
      const handle = context.options().handle
      if (!handle) return unavailable("create", "isn't available: the tenants aren't ready", call)
      const why = handle.refuseCreate()
      if (why !== undefined) return unavailableBecause("create", why, handle.refusal, call)
      if (typeof name !== "string" || name.trim() === "")
        return unavailable("create", "isn't available: give the new tenant a name", call)
      handle.create(name.trim())
      return true
    },
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["switch", "create"], items: (api) => api.tenants() },
})

export { navTenantSwitcher }
export type { NavTenantSwitcherHandle, TenantItem }

import { createSession, defineLocale, defineTenant, memoryRouter, TenantLocation } from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"
import { DataLayer, useTenant } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { useMemo, useState, useSyncExternalStore } from "react"

import { NavTenantSwitcher } from "@/components/ui/nav-tenant-switcher"

const locale = defineLocale("en", { base: en, messages: { tenant: { label: "Team", current: "Team: {name}" } } })

const workspaces = [
  { id: "acme", name: "Acme Studio", role: "Owner" },
  { id: "globex", name: "Globex Labs", role: "Editor" },
  { id: "initech", name: "Initech", role: "Viewer", suspended: true },
]

function activeStore(initial: string) {
  let active = initial
  const listeners = new Set<() => void>()
  return {
    get: () => active,
    set(next: string) {
      active = next
      for (const listener of listeners) listener()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

const active = activeStore("acme")

const teams = defineTenant({
  id: "docs-teams",
  location: { kind: TenantLocation.session },
  list: () => Promise.resolve(workspaces),
  switch: (id) => {
    active.set(id)
    return Promise.resolve()
  },
  canSwitch: (team) => (team.suspended === true ? { allowed: false, reason: "Initech's plan has ended." } : true),
})

function Summary() {
  const { active: team } = useTenant(teams)
  return (
    <p className="text-body text-muted-foreground">
      {team ? `You're in ${team.name} as ${team.role ?? "a member"}.` : "Loading your teams…"}
    </p>
  )
}

export default function NavTenantSwitcherDemo() {
  const [client] = useState(() => new QueryClient())
  const [router] = useState(() => memoryRouter("/"))
  const tenant = useSyncExternalStore(active.subscribe, active.get, active.get)
  const current = useMemo(() => createSession({ user: { id: "docs-user" }, tenant }), [tenant])
  return (
    <DataLayer client={client} session={current} router={router} locale={locale}>
      <div className="flex flex-col items-start gap-items">
        <NavTenantSwitcher tenant={teams} />
        <Summary />
      </div>
    </DataLayer>
  )
}

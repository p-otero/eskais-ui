import { defineApp, defineLocale, memoryRouter } from "@eskais/app-sdk"
import { defineTenant, TenantLocation } from "@eskais/app-sdk/settings"
import en from "@eskais/app-sdk/locales/en.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { useTenant } from "@eskais/app-sdk/settings/react"
import { useState, useSyncExternalStore } from "react"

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

const app = defineApp()
const user = { id: "docs-user" }

function Summary() {
  const { active: team } = useTenant(teams)
  return (
    <p className="text-body text-muted-foreground">
      {team ? `You're in ${team.name} as ${team.role ?? "a member"}.` : "Loading your teams…"}
    </p>
  )
}

export default function NavTenantSwitcherDemo() {
  const [router] = useState(() => memoryRouter("/"))
  const tenant = useSyncExternalStore(active.subscribe, active.get, active.get)
  return (
    <DataLayer app={app} user={user} tenant={tenant} router={router} locale={locale}>
      <div className="flex flex-col items-start gap-items">
        <NavTenantSwitcher tenant={teams} />
        <Summary />
      </div>
    </DataLayer>
  )
}

import { readSettings } from "@eskais/app-sdk/next/server"
import { SettingsHydration } from "@eskais/app-sdk/react"
import type { ReactNode } from "react"

import { preferences } from "../../admin/preferences"
import { AdminProviders } from "../../admin/providers"
import { payload as sessionPayload } from "../../admin/session"

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const payload = await sessionPayload()
  if (!payload?.user) return children
  // Spec: the preferences cookie is read here, so the server renders the chosen density and page size.
  const settings = await readSettings(preferences)
  return (
    <SettingsHydration values={settings}>
      <AdminProviders payload={payload}>{children}</AdminProviders>
    </SettingsHydration>
  )
}

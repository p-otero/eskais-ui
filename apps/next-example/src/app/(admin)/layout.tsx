import { readSettings } from "@eskais/app-sdk/next/server"
import { SettingsHydration } from "@eskais/app-sdk/settings/react"
import type { ReactNode } from "react"

import { preferences } from "../../admin/preferences"
import { AdminProviders } from "../../admin/providers"
import { getUser } from "../../admin/session"

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await getUser()
  if (user === null) return children
  const settings = await readSettings(preferences)
  return (
    <SettingsHydration values={settings}>
      <AdminProviders user={user}>{children}</AdminProviders>
    </SettingsHydration>
  )
}

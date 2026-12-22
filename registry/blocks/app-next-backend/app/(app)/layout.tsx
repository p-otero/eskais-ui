import type { ReactNode } from "react"

import { AppProviders } from "../../admin/providers"
import { getUser } from "../../admin/session"

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await getUser()
  if (user === null) return children
  return <AppProviders user={user}>{children}</AppProviders>
}

import type { ReactNode } from "react"

import { AppProviders } from "../../admin/providers"
import { getSession } from "../../admin/session"

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await getSession()
  if (session?.user == null) return children
  return <AppProviders user={session.user}>{children}</AppProviders>
}

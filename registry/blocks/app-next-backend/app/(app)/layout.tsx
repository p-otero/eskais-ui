import type { ReactNode } from "react"

import { AppProviders } from "../../admin/providers"
import { payload } from "../../admin/session"

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await payload()
  if (session === null) return children
  return <AppProviders payload={session}>{children}</AppProviders>
}

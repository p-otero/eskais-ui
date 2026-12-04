import type { ReactNode } from "react"

import { AdminProviders } from "../../admin/providers"
import { payload as sessionPayload } from "../../admin/session"

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const payload = await sessionPayload()
  if (!payload?.user) return children
  return <AdminProviders payload={payload}>{children}</AdminProviders>
}

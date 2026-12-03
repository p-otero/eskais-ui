import type { ReactNode } from "react"

import { AdminProviders } from "../../admin/providers"
import { getSession } from "../../admin/session"
import type { User } from "../../admin/permissions"

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await getSession()
  const user: User | null = session?.user ?? null
  if (!user) return children
  return <AdminProviders user={user}>{children}</AdminProviders>
}

import { notFound, redirect } from "next/navigation"

import { serverTenants } from "../../../admin/server-backend"
import { sessionGuard } from "../../../admin/session"

/** A page outside any tenant, like the home sign-in lands on, opens in the person's first tenant. */
export default async function IntoTenant({ params }: { params: Promise<{ path: string[] }> }) {
  const path = `/${(await params).path.map((segment) => encodeURIComponent(segment)).join("/")}`
  const session = await sessionGuard.requireSession(path)
  const [first] = await serverTenants.options.list({ signal: new AbortController().signal, session })
  if (first === undefined) notFound()
  redirect(serverTenants.safeNextPath(serverTenants.href(path, first.id), { active: first.id }))
}

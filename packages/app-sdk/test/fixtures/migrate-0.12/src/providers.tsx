import { createSession, defineApprovals } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import type { ReactNode } from "react"

const session = createSession({ user: { id: 1, name: "Ana" } })
const approvals = defineApprovals({ rules: [] })

export function Providers({ children }: { children: ReactNode }) {
  return (
    <DataLayer session={session} approvals={approvals}>
      {children}
    </DataLayer>
  )
}

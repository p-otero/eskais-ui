import { defineQuery } from "@eskais/app-sdk"
import { queryOptionsOf } from "@eskais/app-sdk/query"
import { useQuery } from "@tanstack/react-query"

import { me } from "./actions"
import { syncStatus } from "./api"

export const syncInterval = 5000

export const sync = defineQuery({ key: ["sync"], read: () => syncStatus(), refresh: { interval: syncInterval } })

export function SyncStatus() {
  const status = useQuery(queryOptionsOf(sync, { me }))
  if (status.data === undefined) return null
  return (
    <p role="status">
      {status.data.pending === 0
        ? "Everything is synced."
        : `${String(status.data.pending)} invoice${status.data.pending === 1 ? "" : "s"} waiting to sync`}
    </p>
  )
}

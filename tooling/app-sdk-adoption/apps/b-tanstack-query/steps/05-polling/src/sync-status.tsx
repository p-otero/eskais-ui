import { useResourceCount } from "@eskais/app-sdk/react"

import { invoices } from "./resources"

export const syncInterval = 5000

export const pendingSync = {
  key: "sync",
  count: async () => {
    const response = await fetch("/api/sync")
    if (!response.ok) throw new Error(response.statusText)
    return ((await response.json()) as { pending: number }).pending
  },
}

export function SyncStatus() {
  const sync = useResourceCount(invoices, {}, { read: pendingSync, refresh: { interval: syncInterval } })
  if (sync.count === undefined) return null
  return (
    <p role="status">
      {sync.count === 0
        ? "Everything is synced."
        : `${String(sync.count)} invoice${sync.count === 1 ? "" : "s"} waiting to sync`}
    </p>
  )
}

import { useQuery } from "@tanstack/react-query"

import { syncStatus } from "./api"

export const syncInterval = 5000

export function SyncStatus() {
  const sync = useQuery({ queryKey: ["sync"], queryFn: syncStatus, refetchInterval: syncInterval })
  if (sync.data === undefined) return null
  return (
    <p role="status">
      {sync.data.pending === 0
        ? "Everything is synced."
        : `${String(sync.data.pending)} invoice${sync.data.pending === 1 ? "" : "s"} waiting to sync`}
    </p>
  )
}

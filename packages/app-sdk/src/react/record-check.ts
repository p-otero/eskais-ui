import { hashKey, type QueryClient } from "@tanstack/query-core"

import { isString } from "../core/guards.ts"
import { queryRoot } from "../resource/query-keys.ts"
import { resourceNamed } from "../resource/registered.ts"
import { checkRows } from "../resource/row-check.ts"
import { resourceRecordKey } from "./keys.ts"

const CacheEvent = { updated: "updated" } as const
const QueryAction = { success: "success" } as const

function checkRead(queryKey: readonly unknown[], record: unknown) {
  const [root, name] = queryKey
  if (record === undefined || root !== queryRoot || !isString(name)) return
  const [id, scope] = queryKey.slice(-2)
  const own = [...resourceRecordKey({ queryKey: [queryRoot, name] }, String(id)), scope]
  if (hashKey(own) === hashKey(queryKey)) checkRows(resourceNamed(name), [record])
}

/** Checks each record the client's queries read, whoever asked for it; what the app writes in the cache isn't the backend's. */
export function checkRecordsRead(client: QueryClient): () => void {
  const cache = client.getQueryCache()
  // Spec: this module may load after the first record.
  for (const { queryKey, state } of cache.getAll()) checkRead(queryKey, state.data)
  return cache.subscribe((event) => {
    if (event.type !== CacheEvent.updated || event.action.type !== QueryAction.success) return
    const read = event.action.manual === true ? undefined : cache.get(event.query.queryHash)
    if (read !== undefined) checkRead(read.queryKey, read.state.data)
  })
}

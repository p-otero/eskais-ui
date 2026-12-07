import type { QueryClient } from "@tanstack/react-query"

import { LiveEventType } from "../core/constants.ts"
import type { Errors } from "../errors/define-errors.ts"
import type { AnyLive, LiveConnection, LiveEvent } from "../live/live.ts"
import type { Resource } from "../resource/resource-types.ts"
import type { Session } from "../session/session.ts"
import { writeRow } from "./hooks/use-resource.ts"
import { resourceRecordKey } from "./keys.ts"

/**
 * A row's new values replace it where it shows, and the resource's queries reload as a background refresh would, so
 * held lists keep holding. Never marked as this browser's own change.
 */
export function applyLiveEvents<T, Id, F>(
  client: QueryClient,
  resource: Resource<T, Id, F>,
  events: readonly LiveEvent<T, Id>[],
): Set<string> {
  const stale = new Set<string>()
  for (const event of events) {
    if (event.type === LiveEventType.invalidate) continue
    if ("row" in event) writeRow(client, resource, event.row, { own: false })
    else stale.add(resource.idKey(event.id))
  }
  return stale
}

type Shared = {
  connection: LiveConnection
  users: number
  closing: ReturnType<typeof setTimeout> | undefined
}

const shared = new WeakMap<QueryClient, Map<AnyLive, Shared>>()

export type LiveLayer = { session: Session | undefined; errors: Errors }

function open(client: QueryClient, live: AnyLive, layer: LiveLayer): Shared {
  const coalesce = live.options.coalesce ?? 100
  const stale = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    timer = undefined
    for (const id of stale) void client.invalidateQueries({ queryKey: resourceRecordKey(live.resource, id) })
    stale.clear()
    void client.invalidateQueries({ queryKey: live.resource.queryKey })
  }
  const connection = live.connect({
    session: layer.session,
    errors: layer.errors,
    apply(events) {
      for (const id of applyLiveEvents(client, live.resource, events)) stale.add(id)
      timer ??= setTimeout(flush, coalesce)
    },
  })
  return { connection, users: 0, closing: undefined }
}

export function retainLive(client: QueryClient, live: AnyLive, layer: LiveLayer): () => void {
  let byLive = shared.get(client)
  if (!byLive) {
    byLive = new Map()
    shared.set(client, byLive)
  }
  const known = byLive.get(live)
  const entry = known ?? open(client, live, layer)
  if (!known) byLive.set(live, entry)
  clearTimeout(entry.closing)
  entry.closing = undefined
  entry.users += 1
  const owner = byLive
  let released = false
  return () => {
    if (released) return
    released = true
    entry.users -= 1
    if (entry.users > 0) return
    entry.closing = setTimeout(() => {
      if (entry.users > 0) return
      entry.connection.close()
      owner.delete(live)
    }, 0)
  }
}

export function liveConnectionOf(client: QueryClient, live: AnyLive): LiveConnection | undefined {
  return shared.get(client)?.get(live)?.connection
}

import type { QueryClient } from "@tanstack/react-query"

import { LiveEventType } from "../core/constants.ts"
import type { Errors } from "../errors/define-errors.ts"
import type { AnyLive, LiveEvent, LiveRun } from "../live/live.ts"
import type { Resource } from "../resource/resource-types.ts"
import { sessionScope, type SessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { pinTenant } from "../tenant/tenant.ts"
import { writeRow } from "./hooks/use-resource.ts"
import { isStaleScope, resourceRecordKey } from "./keys.ts"

/**
 * A row's new values replace it where it shows, and the resource's queries reload as a background refresh would, so
 * held lists keep holding. Never marked as this browser's own change.
 */
export function applyLiveEvents<T, Id, F>(
  client: QueryClient,
  resource: Resource<T, Id, F>,
  events: readonly LiveEvent<T, Id>[],
  from?: SessionScope,
): Set<string> {
  const stale = new Set<string>()
  for (const event of events) {
    if (event.type === LiveEventType.invalidate) continue
    if ("row" in event) writeRow(client, resource, event.row, { own: false, from })
    else stale.add(resource.idKey(event.id))
  }
  return stale
}

type Shared = {
  run: LiveRun
  users: number
  closing: ReturnType<typeof setTimeout> | undefined
  /** The session scope it subscribed in: another user's or tenant's opens its own. */
  scope: string
}

const shared = new WeakMap<QueryClient, Map<AnyLive, Shared>>()

export type LiveLayer = { session: Session | undefined; errors: Errors }

const scopeId = (scope: SessionScope) => JSON.stringify(scope)

function open(client: QueryClient, live: AnyLive, layer: LiveLayer): Shared {
  // Security: the subscription keeps the tenant it opened in, and its events are dropped once the layer reads another.
  const session = layer.session === undefined ? undefined : pinTenant(layer.session)
  const from = sessionScope(session)
  const coalesce = live.options.coalesce ?? 100
  const stale = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    timer = undefined
    for (const id of stale) void client.invalidateQueries({ queryKey: resourceRecordKey(live.resource, id) })
    stale.clear()
    void client.invalidateQueries({ queryKey: live.resource.queryKey })
  }
  const run = live.open({
    session,
    errors: layer.errors,
    apply(events) {
      if (isStaleScope(client, from)) return
      for (const id of applyLiveEvents(client, live.resource, events, from)) stale.add(id)
      timer ??= setTimeout(flush, coalesce)
    },
  })
  return { run, users: 0, closing: undefined, scope: scopeId(from) }
}

export function retainLive(client: QueryClient, live: AnyLive, layer: LiveLayer): () => void {
  let byLive = shared.get(client)
  if (!byLive) {
    byLive = new Map()
    shared.set(client, byLive)
  }
  const found = byLive.get(live)
  const known = found?.scope === scopeId(sessionScope(layer.session)) ? found : undefined
  if (found && !known) {
    clearTimeout(found.closing)
    found.run.close()
  }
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
      entry.run.close()
      if (owner.get(live) === entry) owner.delete(live)
    }, 0)
  }
}

export function liveRunOf(client: QueryClient, live: AnyLive): LiveRun | undefined {
  return shared.get(client)?.get(live)?.run
}

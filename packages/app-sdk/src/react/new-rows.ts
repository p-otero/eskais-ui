import { hashKey, type QueryClient, type QueryKey } from "@tanstack/react-query"

import { NewRows } from "../core/constants.ts"
import type { Page } from "../core/contracts.ts"
import { holdNewRows } from "../refresh/new-rows.ts"

type Held = { key: QueryKey; fresh: Page<unknown>; count: number }

type ClientState = {
  held: Map<string, Held>
  listeners: Set<() => void>
  /** When this browser last changed each resource, by key: a reload after it shows its rows at once. */
  changed: Map<string, number>
}

const states = new WeakMap<QueryClient, ClientState>()

function stateOf(client: QueryClient): ClientState {
  const known = states.get(client)
  if (known) return known
  const state: ClientState = { held: new Map(), listeners: new Set(), changed: new Map() }
  states.set(client, state)
  return state
}

function notify(state: ClientState) {
  for (const listener of state.listeners) listener()
}

function forget(state: ClientState, hash: string) {
  if (state.held.delete(hash)) notify(state)
}

/** This browser changed the resource: its next reloads are its own doing and show every row at once. */
export function markOwnChange(client: QueryClient, resource: string) {
  stateOf(client).changed.set(resource, Date.now())
}

type HeldResource<T, Id> = { readonly key: string; idOf(row: T): Id; idKey(id: Id): string }

/**
 * Reads a page for a query that may already be on screen. A reload of a shown page (focus, reconnect, a poll, a
 * remount) keeps its rows in place with their new values and holds rows it didn't show for `applyNewRows`; a first
 * read, a reload after this browser's own change and `NewRows.show` take the page as read.
 */
export async function heldRead<T, Id>(
  client: QueryClient,
  resource: HeldResource<T, Id>,
  queryKey: QueryKey,
  newRows: NewRows,
  read: () => Promise<Page<T>>,
): Promise<Page<T>> {
  const fresh = await read()
  const state = stateOf(client)
  const hash = hashKey(queryKey)
  const shown = client.getQueryData<Page<T>>(queryKey)
  const updatedAt = client.getQueryState(queryKey)?.dataUpdatedAt ?? 0
  const ownChange = state.changed.get(resource.key) ?? Number.NEGATIVE_INFINITY
  if (newRows === NewRows.show || shown === undefined || !Array.isArray(shown.items) || ownChange >= updatedAt) {
    forget(state, hash)
    return fresh
  }
  const idOf = (row: T) => resource.idKey(resource.idOf(row))
  const held = holdNewRows(shown, fresh, idOf)
  if (held.added.length === 0) {
    forget(state, hash)
    return held.page
  }
  state.held.set(hash, { key: queryKey, fresh, count: held.added.length })
  notify(state)
  return held.page
}

/** How many new rows a reload held back for the query. */
export function newRowsOf(client: QueryClient, queryKey: QueryKey): number {
  return stateOf(client).held.get(hashKey(queryKey))?.count ?? 0
}

/** Shows the rows held back for the query: the page as the reload read it. */
export function applyNewRows(client: QueryClient, queryKey: QueryKey): boolean {
  const state = stateOf(client)
  const hash = hashKey(queryKey)
  const held = state.held.get(hash)
  if (!held) return false
  client.setQueryData(held.key, held.fresh)
  forget(state, hash)
  return true
}

export function subscribeNewRows(client: QueryClient, listener: () => void): () => void {
  const { listeners } = stateOf(client)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

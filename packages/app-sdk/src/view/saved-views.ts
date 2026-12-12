import type { CallContext } from "../core/contracts.ts"
import { isRecord, isString } from "../core/guards.ts"
import { localPreferences, type PreferencesStore } from "../preferences/stores.ts"
import { tenantKey } from "../tenant/tenant.ts"
import type { ViewState } from "./view.ts"
import type { ViewAudienceEntry } from "./view-sharing.ts"

export type SavedView<F> = {
  id: string
  label: string
  resource: string
  state: Partial<ViewState<F>>
  /** Seen by the whole tenant when it names no `audience`. */
  shared?: boolean
  /** The groups inside the tenant that see it (`ViewAudience`); only its owner otherwise. */
  audience?: readonly ViewAudienceEntry[]
  /** The user id of whoever saved it, which a store that shares views keeps. */
  owner?: string
  isDefault?: boolean
  /** No other device or colleague sees it. */
  local?: boolean
}

export interface ViewStore<F> {
  list(resource: string, context: CallContext): Promise<SavedView<F>[]>
  save(view: SavedView<F>, context: CallContext): Promise<SavedView<F>>
  remove(id: string, context: CallContext): Promise<void>
}

export function isSavedView(value: unknown): value is SavedView<never> {
  return isRecord(value) && isString(value.id) && isString(value.label) && isString(value.resource)
}

const viewsKey = (resource: string, context: CallContext) => tenantKey(`views:${resource}`, context.session)

export function localViews<F>(store: PreferencesStore = localPreferences()): ViewStore<F> {
  const read = async (key: string): Promise<SavedView<F>[]> => {
    const stored = await store.get(key)
    return Array.isArray(stored) ? stored.filter(isSavedView).map((view) => ({ ...view, local: true })) : []
  }
  const owners = new Map<string, string>()
  return {
    async list(resource, context) {
      const key = viewsKey(resource, context)
      const views = await read(key)
      for (const view of views) owners.set(view.id, key)
      return views
    },
    async save(view, context) {
      const key = viewsKey(view.resource, context)
      const views = await read(key)
      const saved: SavedView<F> = { ...view, local: true }
      const next = views.some((entry) => entry.id === view.id)
        ? views.map((entry) => (entry.id === view.id ? saved : entry))
        : [...views, saved]
      owners.set(view.id, key)
      await store.set(key, next)
      return saved
    },
    async remove(id) {
      const key = owners.get(id)
      if (key === undefined) return
      const views = await read(key)
      await store.set(
        key,
        views.filter((view) => view.id !== id),
      )
    },
  }
}

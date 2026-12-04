import type { CallContext } from "../core/contracts.ts"
import { isRecord, isString } from "../core/guards.ts"
import { localPreferences, type PreferencesStore } from "../preferences/stores.ts"
import type { ViewState } from "./view.ts"

export type SavedView<F> = {
  id: string
  label: string
  resource: string
  state: Partial<ViewState<F>>
  shared?: boolean
  isDefault?: boolean
  /** Kept in this browser only: no other device or colleague sees it. */
  local?: boolean
}

export interface ViewStore<F> {
  list(resource: string, context: CallContext): Promise<SavedView<F>[]>
  save(view: SavedView<F>, context: CallContext): Promise<SavedView<F>>
  remove(id: string, context: CallContext): Promise<void>
}

function isSavedView(value: unknown): value is SavedView<never> {
  return isRecord(value) && isString(value.id) && isString(value.label) && isString(value.resource)
}

const viewsKey = (resource: string) => `views:${resource}`

export function localViews<F>(store: PreferencesStore = localPreferences()): ViewStore<F> {
  const read = async (resource: string): Promise<SavedView<F>[]> => {
    const stored = await store.get(viewsKey(resource))
    return Array.isArray(stored) ? stored.filter(isSavedView).map((view) => ({ ...view, local: true })) : []
  }
  const owners = new Map<string, string>()
  return {
    async list(resource) {
      const views = await read(resource)
      for (const view of views) owners.set(view.id, resource)
      return views
    },
    async save(view) {
      const views = await read(view.resource)
      const saved: SavedView<F> = { ...view, local: true }
      const next = views.some((entry) => entry.id === view.id)
        ? views.map((entry) => (entry.id === view.id ? saved : entry))
        : [...views, saved]
      owners.set(view.id, view.resource)
      await store.set(viewsKey(view.resource), next)
      return saved
    },
    async remove(id) {
      const resource = owners.get(id)
      if (resource === undefined) return
      const views = await read(resource)
      await store.set(
        viewsKey(resource),
        views.filter((view) => view.id !== id),
      )
    },
  }
}

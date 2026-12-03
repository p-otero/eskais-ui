"use client"

import { useEffect, useState, useSyncExternalStore } from "react"

import type { Resource } from "../resource.ts"
import { defineView, type View, type ViewOptions, type ViewSnapshot } from "../view.ts"
import { useDataLayer } from "./data-layer.tsx"

/**
 * A view for the component's life (or the one given), following the `DataLayer`'s router while mounted, and its
 * snapshot: state, selection and saved views.
 */
export function useView<T, Id, F>(
  resource: Resource<T, Id, F>,
  given?: View<T, F, Id>,
  options?: ViewOptions<NoInfer<F>>,
): { view: View<T, F, Id>; snapshot: ViewSnapshot<F> } {
  const { router, preferences } = useDataLayer()
  const [own] = useState(() => given ?? defineView(resource, { ...(preferences ? { preferences } : {}), ...options }))
  const view = given ?? own
  const snapshot = useSyncExternalStore(view.subscribe, view.getSnapshot, view.getSnapshot)
  useEffect(() => (router ? view.attach(router) : undefined), [router, view])
  return { view, snapshot }
}

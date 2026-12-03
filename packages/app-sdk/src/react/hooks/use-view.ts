"use client"

import { useEffect, useState, useSyncExternalStore } from "react"

import type { Resource } from "../../resource/resource.ts"
import { defineView, type View, type ViewOptions, type ViewSnapshot } from "../../view/view.ts"
import { useDataLayer } from "../data-layer.tsx"

export function useView<T, Id, F>(
  resource: Resource<T, Id, F>,
  given?: View<T, F, Id>,
  options?: ViewOptions<NoInfer<F>>,
): { view: View<T, F, Id>; snapshot: ViewSnapshot<F> } {
  const { router, preferences, session } = useDataLayer()
  const [own] = useState(() => given ?? defineView(resource, { ...(preferences ? { preferences } : {}), ...options }))
  const view = given ?? own
  const snapshot = useSyncExternalStore(view.subscribe, view.getSnapshot, view.getSnapshot)
  useEffect(() => (router ? view.attach(router) : undefined), [router, view])
  useEffect(() => {
    const controller = new AbortController()
    view.views.load({ signal: controller.signal, session }).catch(() => undefined)
    return () => controller.abort()
  }, [view, session])
  return { view, snapshot }
}

"use client"

import { useEffect, useState, useSyncExternalStore } from "react"

import type { Resource } from "../../resource/resource.ts"
import { defineView, type View, type ViewOptions, type ViewSnapshot } from "../../view/view.ts"
import { useDataLayer } from "../data-layer.tsx"

export type ViewHookState<T, F, Id = unknown> = ViewSnapshot<F> & {
  view: View<T, F, Id>
  /** @deprecated Read the fields beside it. */
  snapshot: ViewSnapshot<F>
}

export function useView<T, Id, F>(
  resource: Resource<T, Id, F>,
  given?: View<T, F, Id>,
  options?: ViewOptions<NoInfer<F>>,
): ViewHookState<T, F, Id> {
  const { router, preferences, session } = useDataLayer()
  const [own] = useState(
    () =>
      given ??
      defineView(resource, {
        ...(preferences ? { preferences } : {}),
        ...(router ? { search: router.location().search } : {}),
        ...options,
      }),
  )
  const view = given ?? own
  const snapshot = useSyncExternalStore(view.subscribe, view.getSnapshot, view.getSnapshot)
  useEffect(() => view.attach({ router }), [router, view])
  useEffect(() => {
    const controller = new AbortController()
    // Spec: saved views load after hydration, so a server render and the first client render agree; a store that
    // fails leaves the presets.
    view.views.load({ signal: controller.signal, session }).catch(() => undefined)
    return () => controller.abort()
  }, [view, session])
  return { ...snapshot, view, snapshot }
}

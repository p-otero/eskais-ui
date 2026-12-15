import { useEffect, useEffectEvent, useState, useSyncExternalStore, type ComponentType } from "react"

export type ShowcasePageLoader = (params: URLSearchParams) => Promise<ComponentType>

export type ShowcaseLocation = {
  pathname: string
  search: string
  hash: string
}

const listeners = new Set<() => void>()

function readLocation(): ShowcaseLocation {
  return { pathname: location.pathname, search: location.search, hash: location.hash }
}

let snapshot: ShowcaseLocation = readLocation()

export function syncShowcaseLocation() {
  const next = readLocation()
  if (next.pathname === snapshot.pathname && next.search === snapshot.search && next.hash === snapshot.hash) return
  snapshot = next
  for (const listener of listeners) listener()
}

export function subscribeShowcaseLocation(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener("popstate", syncShowcaseLocation)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener("popstate", syncShowcaseLocation)
  }
}

export function readShowcaseLocation(): ShowcaseLocation {
  return snapshot
}

let pendingLoad: Promise<void> = Promise.resolve()

export function waitShowcasePageLoaded(): Promise<void> {
  return pendingLoad
}

export function useShowcasePage(resolvePage: (params: URLSearchParams) => ShowcasePageLoader) {
  const loc = useSyncExternalStore(subscribeShowcaseLocation, readShowcaseLocation, readShowcaseLocation)
  const [state, setState] = useState<{ key: string; Component: ComponentType | null; wrapAppearance: boolean }>({
    key: "",
    Component: null,
    wrapAppearance: false,
  })
  const resolveEvent = useEffectEvent(resolvePage)

  useEffect(() => {
    let active = true
    const params = new URLSearchParams(loc.search)
    const demo = params.get("demo")
    const wrapAppearance = demo !== null && demo !== ""
    const key = `${loc.pathname}${loc.search}`
    const loader = resolveEvent(params)
    const work = loader(params).then((Component) => {
      if (active) setState({ key, Component, wrapAppearance })
    })
    pendingLoad = work.then(
      () => undefined,
      () => undefined,
    )
    return () => {
      active = false
    }
  }, [loc.pathname, loc.search])

  return state
}

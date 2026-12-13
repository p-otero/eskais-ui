import { useSyncExternalStore } from "react"

const subscribe = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange)
  return () => window.removeEventListener("hashchange", onChange)
}

/** The page's `location.hash`; empty on the server and while the prerendered page hydrates. */
function useLocationHash() {
  return useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => "",
  )
}

export { useLocationHash }

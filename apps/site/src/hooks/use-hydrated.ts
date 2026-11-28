import { useSyncExternalStore } from "react"

const subscribeToNothing = () => () => {}

/** False on the server and while the prerendered page hydrates, true from then on. */
function useHydrated() {
  return useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  )
}

export { useHydrated }

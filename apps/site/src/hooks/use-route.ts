import { startTransition, useEffect, useLayoutEffect, useState } from "react"

import { commitRoute, currentRoute, subscribe } from "../router"

/**
 * The route on screen. A navigation updates it in a transition, so the last page stays until the next one has loaded
 * instead of a blank spinner, and its table of contents never describes the page that's leaving.
 */
function useRoute() {
  const [route, setRoute] = useState(currentRoute)
  useEffect(() => {
    const update = () => {
      startTransition(() => {
        setRoute(currentRoute())
      })
    }
    update()
    // oxlint-disable-next-line p-otero/prefer-sync-external-store -- useSyncExternalStore renders a change synchronously, never in a transition, so the next page would suspend into the spinner
    return subscribe(update)
  }, [])
  return route
}

/** For the shell: tells the router the page for `route` is on screen, so it scrolls where the navigation asked. */
function useCommitRoute(route: string) {
  useLayoutEffect(() => {
    commitRoute(route)
  }, [route])
}

export { useCommitRoute, useRoute }

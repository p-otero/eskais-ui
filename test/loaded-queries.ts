import type { QueryClient } from "@tanstack/react-query"
import { getConfig } from "@testing-library/react"

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0))

const nothingFetching = (client: QueryClient) =>
  new Promise<void>((resolve) => {
    if (client.isFetching() === 0) {
      resolve()
      return
    }
    const stop = client.getQueryCache().subscribe(() => {
      if (client.isFetching() > 0) return
      stop()
      resolve()
    })
  })

/**
 * Waits until `client` has read everything on screen, what those reads asked for in turn included, so a `findBy` after
 * it waits for one render. Alone, `findBy` spends its second on the reads too, and prints the page at every miss.
 */
export function loadedQueries(client: QueryClient) {
  // Spec: not inside `act`. A test that runs out of time there leaves it open, and nothing the next ones render is drawn.
  return getConfig().asyncWrapper(async () => {
    do {
      await nothingFetching(client)
      await nextTask()
    } while (client.isFetching() > 0)
  })
}

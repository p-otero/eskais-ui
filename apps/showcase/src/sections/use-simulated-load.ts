import { useEffect, useState } from "react"

/** True for `ms` after each change of `reloads`, like a request that takes that long; true on the first render too. */
export function useSimulatedLoad(reloads: number, ms: number) {
  const [loaded, setLoaded] = useState(reloads - 1)
  useEffect(() => {
    const timer = setTimeout(() => {
      setLoaded(reloads)
    }, ms)
    return () => {
      clearTimeout(timer)
    }
  }, [reloads, ms])
  return loaded !== reloads
}

import { useCallback, useEffect, useState } from "react"

import { readState, type AppState } from "./api"

export function useAppState() {
  const [state, setState] = useState<AppState>()
  const [error, setError] = useState<string>()
  const refresh = useCallback(async () => {
    try {
      setState(await readState())
      setError(undefined)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])
  return { state, error, refresh }
}

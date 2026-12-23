import { useEffect, useEffectEvent } from "react"

/** Calls `ran` with `value` from an Effect, so a test sees whether a component's effects ran, and for which value. */
export function useEffectCall<T>(ran: (value: T) => void, value: T) {
  const call = useEffectEvent(ran)
  useEffect(() => {
    call(value)
  }, [value])
}

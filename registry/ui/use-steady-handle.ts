import { useState } from "react"

/**
 * The first handle `usePrimitive` gave for this instance, kept for every render after.
 * Perf: a controlled option that differs from the state gives each render a new preview handle, and parts under a
 * new handle mount their content again; the steady one gets the change through the parts' subscriptions instead.
 */
function useSteadyHandle<Handle extends { instance: object }>(handle: Handle): Handle {
  const [held, hold] = useState(handle)
  if (held.instance === handle.instance) return held
  hold(handle)
  return handle
}

export { useSteadyHandle }

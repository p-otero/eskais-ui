import { useEffect, useState, useSyncExternalStore } from "react"

import { createFakeAgent } from "./fake-agent"

function useFakeAgent(options: { step?: number; tick?: number }) {
  const [agent] = useState(() => createFakeAgent(options))
  const state = useSyncExternalStore(agent.subscribe, agent.get, agent.get)
  useEffect(() => () => agent.dispose(), [agent])
  return [state, agent] as const
}

export { useFakeAgent }

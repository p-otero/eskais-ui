import { registerTools } from "@ui-sdk/react/agent"
import { useEffect } from "react"

import { agent } from "../agent"

/**
 * Publishes the page's `snapshot`, `query` and `act` through WebMCP while the demo shows, so a browser's agent runs the
 * shop. A step on something marked `data-agent-confirm` still waits for the site's approval dialog.
 */
export function useAgentTools() {
  useEffect(() => registerTools(agent, { allow: () => true }), [])
}

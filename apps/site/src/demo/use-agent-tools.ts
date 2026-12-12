import { registerTools, type AgentAction } from "@ui-sdk/react/agent"
import { useEffect, useEffectEvent } from "react"

import { isRecord } from "@/lib/narrow"

import { agent, askPersonFor } from "../agent"
import { approveOrder } from "./orders"
import { orderService } from "./services"
import { useText } from "./use-text"

/**
 * Publishes the page's `snapshot`, `query` and `act` through WebMCP while the demo shows, so a browser's agent runs the
 * shop. A step on something marked `data-agent-confirm` still waits for the site's approval dialog.
 */
export function useAgentTools() {
  useEffect(() => registerTools(agent, { allow: () => true }), [])
}

function orderNumberOf(args: unknown[]) {
  const [first] = args
  const target = isRecord(first) ? first.target : undefined
  const id = isRecord(target) ? target.id : undefined
  return orderService.rows().find((row) => String(row.id) === String(id))?.number
}

/**
 * A person confirms an approval in the order's menu, so an agent's `orders.approve` waits for the same person, in the
 * site's approval dialog, in the shop's language.
 */
export function useApprovalByPerson() {
  const text = useText()
  const sentence = useEffectEvent((step: AgentAction) =>
    step.component === "resource-action" && step.label === approveOrder.id && step.action === "run"
      ? text("demo.orders.agentApprove", { number: orderNumberOf(step.args) ?? "?" })
      : undefined,
  )
  useEffect(() => askPersonFor((step) => sentence(step)), [])
}

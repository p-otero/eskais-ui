import { createAgent } from "@ui-sdk/react/agent"
import {
  AgentRefusalKind,
  expectAgentAllowed,
  expectAgentNeedsApproval,
  expectAgentRefused,
} from "@eskais/app-sdk/testing"
import { expect, test } from "vitest"

const agent = createAgent()

test("an agent works the orders within its limits", async () => {
  const { values } = await expectAgentAllowed(agent, { ref: "Search orders", action: "setValue", args: ["Acme"] })
  expect(values).toBeDefined()
  await expectAgentRefused(
    agent,
    { ref: "Refund", action: "press" },
    { code: AgentRefusalKind.unavailable, reason: "isn't paid" },
  )
  await expectAgentNeedsApproval(agent, { ref: "Delete order", action: "press" })
})

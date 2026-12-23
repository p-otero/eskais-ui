import { createAgent } from "@ui-sdk/react/agent"
import { expectAgentRefused } from "@eskais/app-sdk/testing"
import { test } from "vitest"

const agent = createAgent()

test("an agent can't delete an order", async () => {
  await expectAgentRefused(agent, { ref: "Delete order", action: "press" }, { action: "orders.remove" })
})

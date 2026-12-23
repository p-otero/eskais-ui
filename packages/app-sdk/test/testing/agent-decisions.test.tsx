import { cleanup, render, screen } from "@testing-library/react"
import { definePrimitive } from "@ui-sdk/core"
import { mount } from "@ui-sdk/core/testing"
import { createAgent, registerTools } from "@ui-sdk/react/agent"
import { Button } from "@ui-sdk/react/button"
import { useState } from "react"
import { afterEach, describe, expect, test } from "vitest"

import { refusedError, unavailableError } from "../../src/core/decision.ts"
import { dataLabelsEs } from "../../src/testing/index.ts"
import { decisionOf, DecisionKind, RefusalKind } from "../../src/index.ts"
import { Oversight } from "../../src/index.ts"
import { pageAgent, provideModelContext, type AgentPage, type AgentPageCall } from "../../src/testing/page-agent.ts"

const agent = createAgent()

const orders = definePrimitive({
  name: "orders-es",
  options: {},
  state: () => ({}),
  api: () => ({
    markPaid: () => {
      throw unavailableError("orders.markPaid", "Tu rol solo puede consultar.", dataLabelsEs.refusal)
    },
    publish: () => {
      throw refusedError("publish", "the app is read-only")
    },
  }),
  slots: (slot) => ({ root: slot({ attrs: () => ({ role: "group" }) }) }),
  agent: { actions: ["markPaid", "publish"] },
})

function Projects() {
  const [projects, setProjects] = useState(["Atlas", "Borealis"])
  return (
    <div>
      <p>{projects.join(", ")}</p>
      <Button
        data-agent-confirm="Deletes Atlas and all its files"
        onClick={() => setProjects((all) => all.filter((name) => name !== "Atlas"))}
      >
        Delete Atlas
      </Button>
      <Button onClick={() => setProjects((all) => [...all, "Cygnus"])}>Add Cygnus</Button>
    </div>
  )
}

const views: { unmount: () => void }[] = []
afterEach(() => {
  for (const view of views.splice(0)) view.unmount()
  cleanup()
})

function standInPage(): AgentPage {
  return {
    evaluate: (pageFunction: (call: AgentPageCall) => Promise<unknown>, call: AgentPageCall) => pageFunction(call),
    addInitScript: (script: () => void) => {
      script()
      return Promise.resolve()
    },
  }
}

describe("an agent's failed step reads as a decision", () => {
  test("a refusal worded in the app's language keeps its code and action", async () => {
    views.push(mount(orders, {}, `<root aria-label="Pedidos"></root>`))
    const result = await agent.act({ steps: [{ ref: "Pedidos", action: "markPaid" }] })
    expect(result.ok).toBe(false)
    expect(decisionOf(result.error)).toEqual({
      kind: DecisionKind.denied,
      code: RefusalKind.unavailable,
      reason: "orders.markPaid no está disponible: Tu rol solo puede consultar.",
      rule: "orders.markPaid",
    })
    const refused = await agent.act({ steps: [{ ref: "Pedidos", action: "publish" }] })
    expect(decisionOf(refused.error)).toMatchObject({ kind: DecisionKind.denied, code: RefusalKind.refused })
  })

  test("a step on a control that asks to confirm needs a person; a failure that isn't a refusal reads as none", async () => {
    render(<Projects />)
    const waiting = await agent.act({ steps: [{ ref: "Delete Atlas", action: "press" }] })
    expect(decisionOf(waiting.error)).toMatchObject({
      kind: DecisionKind.needsApproval,
      requirements: [{ kind: Oversight.confirm, reason: "Deletes Atlas and all its files" }],
    })
    const missing = await agent.act({ steps: [{ ref: "Nothing here", action: "press" }] })
    expect(missing.ok).toBe(false)
    expect(decisionOf(missing.error)).toBeUndefined()
  })
})

describe("pageAgent", () => {
  test("drives the app's WebMCP tools in the page, with the app's allow", async () => {
    const page = standInPage()
    await provideModelContext(page)
    const unregister = registerTools(agent, { allow: (step) => step.confirm === undefined })
    try {
      render(<Projects />)
      const inPage = pageAgent(page)
      expect(await inPage.act({ steps: [{ ref: "Add Cygnus", action: "press" }] })).toMatchObject({ ok: true })
      const entries = await inPage.snapshot()
      expect(entries.find((entry) => entry.label === "Delete Atlas")?.confirm).toBe("Deletes Atlas and all its files")
      const asked = await inPage.act({ steps: [{ ref: "Delete Atlas", action: "press" }] })
      expect(decisionOf(asked.error)).toMatchObject({ kind: DecisionKind.denied, code: RefusalKind.refused })
      expect(screen.getByText("Atlas, Borealis, Cygnus")).toBeDefined()
    } finally {
      unregister()
    }
  })

  test("drives a bridge the app put on a global", async () => {
    Reflect.set(globalThis, "testAgent", agent)
    try {
      views.push(mount(orders, {}, `<root aria-label="Release"></root>`))
      const result = await pageAgent(standInPage(), { global: "testAgent" }).act({
        steps: [{ ref: "Release", action: "publish" }],
      })
      expect(decisionOf(result.error)).toMatchObject({ kind: DecisionKind.denied, rule: "publish" })
    } finally {
      Reflect.deleteProperty(globalThis, "testAgent")
    }
  })
})

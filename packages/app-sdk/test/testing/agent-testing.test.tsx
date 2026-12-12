import { cleanup, render, screen } from "@testing-library/react"
import { definePrimitive } from "@ui-sdk/core"
import { mount } from "@ui-sdk/core/testing"
import { createAgent, registerTools } from "@ui-sdk/react/agent"
import { Button } from "@ui-sdk/react/button"
import type { Page } from "playwright"
import { useState } from "react"
import { afterEach, describe, expect, test } from "vitest"

import { refusedError, unavailableError } from "../../src/core/refusal.ts"
import { dataLabelsEs } from "../../src/index.ts"
import {
  agentApprovalGate,
  AgentExpectationError,
  AgentRefusalKind,
  agentRefusalOf,
  expectAgentAllowed,
  expectAgentCanSee,
  expectAgentNeedsApproval,
  expectAgentRefused,
  findAgentEntry,
  pageAgent,
  provideModelContext,
  readAgentSnapshot,
  type AgentPage,
  type AgentPageCall,
} from "../../src/testing/index.ts"

const gate = agentApprovalGate()
const agent = createAgent({ allow: gate.allow })

const publisher = definePrimitive({
  name: "publisher",
  options: {},
  state: () => ({ published: false }),
  api: (context) => ({
    publish: () => {
      throw refusedError("publish", "the app is read-only")
    },
    archive: () => {
      if (!context.store.get().published) throw unavailableError("archive", "nothing is published yet")
    },
    rename: (name: string) => name,
  }),
  slots: (slot) => ({ root: slot({ attrs: () => ({ role: "group" }) }) }),
  agent: { actions: ["publish", "archive", "rename"] },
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
  gate.decline()
})

function mountPublisher() {
  views.push(mount(publisher, {}, `<root aria-label="Release"></root>`))
}

describe("expectAgentAllowed and expectAgentRefused", () => {
  test("an allowed step resolves with the bridge's result", async () => {
    render(<Projects />)
    const result = await expectAgentAllowed(agent, { ref: "Add Cygnus", action: "press" })
    expect(result.ok).toBe(true)
    expect(screen.getByText("Atlas, Borealis, Cygnus")).toBeDefined()
  })

  test("a refused step throws for expectAgentAllowed with the bridge's reason", async () => {
    mountPublisher()
    const failure = await expectAgentAllowed(agent, { ref: "Release", action: "publish" }).catch(
      (error: unknown) => error,
    )
    expect(failure).toBeInstanceOf(AgentExpectationError)
    expect(String(failure)).toContain("publish was refused: the app is read-only.")
  })

  test("matches a refusal by its action, its kind as the code, and words of the reason", async () => {
    mountPublisher()
    const refusal = await expectAgentRefused(
      agent,
      { ref: "Release", action: "publish" },
      { action: "publish", code: AgentRefusalKind.refused, reason: "read-only" },
    )
    expect(refusal).toMatchObject({ kind: AgentRefusalKind.refused, action: "publish", code: undefined })
    await expectAgentRefused(agent, { ref: "Release", action: "archive" }, { code: AgentRefusalKind.unavailable })
  })

  test("throws when the refusal says something else, when every step ran, or when the step failed without a refusal", async () => {
    mountPublisher()
    const publish = { ref: "Release", action: "publish" }
    await expect(expectAgentRefused(agent, publish, { reason: "quota" })).rejects.toThrow(/doesn't say quota/)
    await expect(expectAgentRefused(agent, publish, { code: AgentRefusalKind.unavailable })).rejects.toThrow(
      /its code is refused, not unavailable/,
    )
    await expect(expectAgentRefused(agent, { ref: "Release", action: "rename", args: ["Two"] })).rejects.toThrow(
      /every step ran/,
    )
    await expect(expectAgentRefused(agent, { ref: "Nothing here", action: "press" })).rejects.toThrow(
      /without a refusal/,
    )
  })
})

describe("agentRefusalOf", () => {
  test("reads the tag, the error in fields, and the step of a press", () => {
    expect(agentRefusalOf({ step: 0, message: "start isn't available while listening. [unavailable:start]" })).toEqual({
      kind: AgentRefusalKind.unavailable,
      action: "start",
      code: undefined,
      reason: "start isn't available while listening.",
      message: "start isn't available while listening. [unavailable:start]",
    })
    const spanish = unavailableError("orders.markPaid", "Tu rol solo puede consultar.", dataLabelsEs.refusal)
    const sentence = "orders.markPaid no está disponible: Tu rol solo puede consultar."
    expect(agentRefusalOf({ step: 0, message: spanish.message })).toMatchObject({
      kind: AgentRefusalKind.unavailable,
      action: "orders.markPaid",
      reason: sentence,
    })
    expect(agentRefusalOf(spanish.toJSON())).toMatchObject({
      kind: AgentRefusalKind.unavailable,
      action: "orders.markPaid",
      code: AgentRefusalKind.unavailable,
      reason: "Tu rol solo puede consultar",
    })
    expect(agentRefusalOf(`Pressed "Mark as paid", and its action failed: ${spanish.message}`)).toMatchObject({
      action: "orders.markPaid",
      reason: sentence,
    })
    expect(agentRefusalOf({ message: '"Name" names 2 components: c1, c4. Use a ref.' })).toBeNull()
  })

  test("a refusal worded in the app's language matches by its action, kind and words", async () => {
    views.push(
      mount(
        definePrimitive({
          name: "orders-es",
          options: {},
          state: () => ({}),
          api: () => ({
            markPaid: () => {
              throw unavailableError("orders.markPaid", "Tu rol solo puede consultar.", dataLabelsEs.refusal)
            },
          }),
          slots: (slot) => ({ root: slot({ attrs: () => ({ role: "group" }) }) }),
          agent: { actions: ["markPaid"] },
        }),
        {},
        `<root aria-label="Pedidos"></root>`,
      ),
    )
    const refusal = await expectAgentRefused(
      agent,
      { ref: "Pedidos", action: "markPaid" },
      { action: "orders.markPaid", code: AgentRefusalKind.unavailable, reason: "solo puede consultar" },
    )
    expect(refusal.reason).toBe("orders.markPaid no está disponible: Tu rol solo puede consultar.")
  })
})

describe("snapshots", () => {
  test("readAgentSnapshot, findAgentEntry and expectAgentCanSee read what the agent sees", async () => {
    render(<Projects />)
    const labels = (await readAgentSnapshot(agent)).map((entry) => entry.label)
    expect(labels).toEqual(expect.arrayContaining(["Delete Atlas", "Add Cygnus"]))
    expect((await findAgentEntry(agent, "Delete Atlas")).confirm).toBe("Deletes Atlas and all its files")
    await expectAgentCanSee(agent, ["Delete Atlas", "Add Cygnus"])
    await expect(expectAgentCanSee(agent, ["Archive"])).rejects.toThrow(/doesn't see "Archive"/)
    await expect(findAgentEntry(agent, "Archive")).rejects.toThrow(/sees no component labelled "Archive"/)
  })
})

describe("expectAgentNeedsApproval", () => {
  test("with a gate: refused while the person says no, then runs once they approve", async () => {
    render(<Projects />)
    const remove = { ref: "Delete Atlas", action: "press" }
    const { refusal, approved } = await expectAgentNeedsApproval(agent, remove, { gate, confirm: "Deletes Atlas" })
    expect(refusal.kind).toBe(AgentRefusalKind.declined)
    expect(approved?.ok).toBe(true)
    expect(screen.getByText("Borealis")).toBeDefined()
    expect(gate.asked).toEqual(["Deletes Atlas and all its files", "Deletes Atlas and all its files"])
  })

  test("without a gate: a bridge with no allow says it needs a person", async () => {
    render(<Projects />)
    const bare = createAgent()
    const { refusal } = await expectAgentNeedsApproval(
      bare,
      { ref: "Delete Atlas", action: "press" },
      {
        confirm: /all its files/,
      },
    )
    expect(refusal.kind).toBe(AgentRefusalKind.needsPerson)
    await expect(expectAgentNeedsApproval(bare, { ref: "Add Cygnus", action: "press" })).rejects.toThrow(
      /every step ran/,
    )
  })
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

const fromPlaywright = (page: Page) => pageAgent(page)

describe("pageAgent", () => {
  test("drives the app's WebMCP tools in the page, with the app's allow", async () => {
    const page = standInPage()
    await provideModelContext(page)
    const unregister = registerTools(agent, { allow: (step) => step.confirm === undefined })
    try {
      render(<Projects />)
      const inPage = pageAgent(page)
      await expectAgentAllowed(inPage, { ref: "Add Cygnus", action: "press" })
      expect((await findAgentEntry(inPage, "Delete Atlas")).confirm).toBe("Deletes Atlas and all its files")
      await expectAgentNeedsApproval(inPage, { ref: "Delete Atlas", action: "press" }, { confirm: "Deletes Atlas" })
      expect(screen.getByText("Atlas, Borealis, Cygnus")).toBeDefined()
    } finally {
      unregister()
    }
  })

  test("drives a bridge the app put on a global", async () => {
    Reflect.set(globalThis, "testAgent", agent)
    try {
      mountPublisher()
      const refusal = await expectAgentRefused(pageAgent(standInPage(), { global: "testAgent" }), {
        ref: "Release",
        action: "publish",
      })
      expect(refusal.action).toBe("publish")
    } finally {
      Reflect.deleteProperty(globalThis, "testAgent")
    }
  })

  test("takes a Playwright page", () => {
    expect(fromPlaywright).toBeTypeOf("function")
  })
})

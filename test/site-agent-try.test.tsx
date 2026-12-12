import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, test } from "vitest"

import { Button } from "@/components/ui/button"

import { agent, AgentApproval, askPersonFor } from "../apps/site/src/agent"
import { AgentView } from "../apps/site/src/landing/agent-view"

const row = (name: string) =>
  within(screen.getByLabelText("What the agent does")).getByText(name, { selector: "span" }).closest("div")

async function startRun() {
  const user = userEvent.setup({ delay: null })
  render(
    <>
      <AgentView />
      <AgentApproval />
    </>,
  )
  const readBefore = row("Read")?.textContent
  await user.click(screen.getByRole("button", { name: "Run the agent" }))
  const prompt = await screen.findByRole("alertdialog", { name: "An agent needs your approval" }, { timeout: 5000 })
  return { user, prompt, readBefore }
}

test("the agent reads the card, calls approveProposal, and waits for the person, who approves", async () => {
  const { user, prompt, readBefore } = await startRun()
  expect(row("Read")?.textContent, "what the agent read is what the row promised").toBe(readBefore)
  expect(row("Confirm")?.getAttribute("aria-current")).toBe("step")
  expect(row("Read")?.textContent).toContain('agent-task-proposals "Proposal decisions" · needs a person')
  expect(row("Read")?.textContent).toContain('button "Approve proposal T-011" · needs a person')
  expect(row("Act")?.textContent).toContain('approveProposal("T-011")')
  expect(prompt.textContent).toContain("approving starts agents")
  expect(screen.getByText("waits for a person")).toBeTruthy()

  await user.click(within(prompt).getByRole("button", { name: "Approve" }))
  await screen.findByText("moved to todo", undefined, { timeout: 3000 })
  expect(row("Result")?.getAttribute("aria-current")).toBe("step")
  expect(row("Result")?.textContent).toContain("ok true")
  expect(row("Result")?.textContent).toContain("status todo")

  await user.click(screen.getByRole("button", { name: "Reset the demo" }))
  expect(screen.getByText("waits for a person")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Run the agent" })).toBeTruthy()
})

test("denying the prompt fails the step with the bridge's reason, and the card stays proposed", async () => {
  const { user, prompt } = await startRun()
  await user.click(within(prompt).getByRole("button", { name: "Deny" }))
  await screen.findByText("The step failed, so the card stays as it was.", undefined, { timeout: 3000 })
  expect(row("Result")?.textContent).toContain("ok false")
  expect(row("Result")?.textContent).toMatch(/error \S/)
  expect(row("Result")?.textContent).toContain("status proposed")
  expect(row("Confirm")?.textContent).toContain("answer denied")
  expect(screen.getByText("waits for a person")).toBeTruthy()
})

test("a step an app asks a person about waits for the approval dialog, though its control has no confirm mark", async () => {
  const user = userEvent.setup({ delay: null })
  let pressed = 0
  render(
    <>
      <Button onClick={() => (pressed += 1)}>Ship the order</Button>
      <AgentApproval />
    </>,
  )
  const stop = askPersonFor((step) => (step.label === "Ship the order" ? { sentence: "ship the order" } : undefined))
  try {
    const denied = agent.act({ steps: [{ ref: "Ship the order", action: "press" }] })
    const prompt = await screen.findByRole("alertdialog", { name: "An agent needs your approval" })
    expect(prompt.textContent).toContain("What it does: ship the order")
    await user.click(within(prompt).getByRole("button", { name: "Deny" }))
    expect((await denied).ok).toBe(false)
    expect(pressed).toBe(0)
  } finally {
    stop()
  }
  const free = await agent.act({ steps: [{ ref: "Ship the order", action: "press" }] })
  expect(free.ok, free.error?.message).toBe(true)
  expect(pressed).toBe(1)
})

test("the approval dialog speaks the language of the app that asks", async () => {
  const user = userEvent.setup({ delay: null })
  render(
    <>
      <Button>Enviar el pedido</Button>
      <AgentApproval />
    </>,
  )
  const stop = askPersonFor(() => ({
    sentence: "enviar el pedido",
    words: {
      lang: "es",
      title: "Un agente necesita tu aprobación",
      does: (sentence) => `Qué va a hacer: ${sentence}`,
      deny: "Denegar",
      approve: "Aprobar",
    },
  }))
  try {
    const approved = agent.act({ steps: [{ ref: "Enviar el pedido", action: "press" }] })
    const prompt = await screen.findByRole("alertdialog", { name: "Un agente necesita tu aprobación" })
    expect(prompt.textContent).toBe("Un agente necesita tu aprobaciónQué va a hacer: enviar el pedidoDenegarAprobar")
    expect(within(prompt).getByText("Aprobar").closest("[lang]")?.getAttribute("lang")).toBe("es")
    await user.click(within(prompt).getByRole("button", { name: "Aprobar" }))
    expect((await approved).ok).toBe(true)
  } finally {
    stop()
  }
})

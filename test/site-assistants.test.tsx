import { act, render, screen } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { beforeAll, expect, test, vi } from "vitest"

import { Assistants } from "../apps/site/src/landing/assistants"

vi.stubGlobal(
  "IntersectionObserver",
  class {
    #onChange: (entries: { isIntersecting: boolean }[]) => void
    constructor(onChange: (entries: { isIntersecting: boolean }[]) => void) {
      this.#onChange = onChange
    }
    observe = () => this.#onChange([{ isIntersecting: true }])
    disconnect = vi.fn()
  },
)

const loadStage = () => import("../apps/site/src/landing/assistants-stage")

beforeAll(loadStage, 60_000)

const agent = createAgent()

const press = async (ref: string) => {
  const result = await act(() => agent.act({ steps: [{ ref, action: "press" }] }))
  expect(result.ok, result.error?.message).toBe(true)
}

test("an agent starts each assistant on the live table, one at a time, and closes it", async () => {
  await act(async () => {
    render(<Assistants />)
    await loadStage()
  })
  screen.getByRole("button", { name: "New customer" })

  await press("Start the tour")
  expect(screen.getByText("Step 1 of 6")).toBeTruthy()

  await press("Ask the copilot")
  expect(screen.getByRole("button", { name: /Move every email/ })).toBeTruthy()
  expect(screen.queryByText("Step 1 of 6")).toBeNull()

  await press("Record a task")
  expect(screen.getByRole("button", { name: "Record a process" })).toBeTruthy()
  expect(screen.queryByRole("button", { name: /Move every email/ })).toBeNull()

  await press("Close it")
  expect(screen.queryByRole("button", { name: "Record a process" })).toBeNull()
}, 60_000)

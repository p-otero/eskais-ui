import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, beforeAll, expect, test, vi } from "vitest"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PageCopilot } from "@/components/ui/page-copilot"
import { Select } from "@/components/ui/select"
import {
  copilotAnswerSchema,
  parseCopilotAnswer,
  readAnswerLines,
  type CopilotAnswer,
  type CopilotRequest,
  type ProposeSteps,
} from "@/lib/copilot-answer"
import { SnapshotTail } from "@/lib/page-step-agent"

vi.setConfig({ testTimeout: 30_000 })

// Workaround: a run waits on timers and on React at once, which never ends inside "act".
beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = false
})
afterEach(cleanup)

let approve = false
const agent = createAgent({ allow: (step) => step.confirm === undefined || approve })
const steps = () => agent.snapshot().find(({ label }) => label === "Copilot")?.steps
const act = (action: string, ...args: unknown[]) => agent.act({ steps: [{ ref: "Copilot", action, args }] })
const slow = { timeout: 8000 }

const sizes = [
  { value: "s", label: "Small" },
  { value: "m", label: "Medium" },
]

function Page({ propose, onErase }: { propose: ProposeSteps; onErase?: () => void }) {
  return (
    <>
      <Input aria-label="Name" defaultValue="Ana" />
      <Select aria-label="Size" options={sizes} defaultValue="s" />
      <Button variant="destructive" data-agent-confirm="Erases the shop" onClick={onErase}>
        Erase
      </Button>
      <PageCopilot propose={propose} />
    </>
  )
}

const answering =
  (answer: CopilotAnswer): ProposeSteps =>
  () =>
    answer

function field(label: string) {
  return screen.getByLabelText<HTMLInputElement>(label)
}

test("an agent finds the copilot and every control it draws", async () => {
  render(<Page propose={answering({ steps: [{ control: "Name", value: "Eva" }] })} />)
  await screen.findByLabelText("What do you want to change?")
  const components = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== SnapshotTail.more)
  for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  const copilot = components.find(({ label }) => label === "Copilot")
  expect(copilot?.actions).toEqual(expect.arrayContaining(["ask", "drop", "correct", "apply", "undo", "stop"]))
  expect(components.map(({ label }) => label)).toContain("What do you want to change?")
})

test("an agent asks, corrects, drops and applies a plan, and undoes it", async () => {
  render(
    <Page
      propose={answering({
        steps: [
          { control: "Name", value: "Eva" },
          { control: "Size", value: "Medium" },
        ],
      })}
    />,
  )
  await screen.findByLabelText("What do you want to change?")
  expect((await act("ask", "Rename and grow")).ok).toBe(true)
  expect(steps()).toEqual(["1. Name → Eva", "2. Size → Medium"])
  expect((await act("correct", 1, "Iria")).ok).toBe(true)
  expect((await act("drop", 2)).ok).toBe(true)
  expect(field("Name").value).toBe("Ana")
  expect((await act("apply")).ok).toBe(true)
  await waitFor(() => {
    expect(field("Name").value).toBe("Iria")
  }, slow)
  await waitFor(() => {
    expect(agent.snapshot().find(({ label }) => label === "Copilot")?.status).toBe("done")
  }, slow)
  expect(screen.getByRole("combobox", { name: "Size" }).textContent).toContain("Small")
  expect((await act("undo")).ok).toBe(true)
  expect(field("Name").value).toBe("Ana")
  expect((await act("discard")).ok).toBe(true)
  expect(await screen.findByLabelText("What do you want to change?")).toBeTruthy()
})

test("an agent hears why the copilot can't do what it asks, and nothing changes", async () => {
  render(<Page propose={answering({ steps: [{ control: "Size", value: "Huge" }] })} />)
  await screen.findByLabelText("What do you want to change?")
  const before: [string, unknown[], string][] = [
    ["apply", [], "there is no plan to change before it runs"],
    ["cancel", [], "no proposal is on its way"],
    ["undo", [], "no run has just ended"],
    ["save", [], "this app keeps no processes"],
    ["stop", [], "no plan is running"],
    ["ask", [""], "takes what to do, in words"],
  ]
  for (const [action, args, why] of before) {
    const refused = await act(action, ...args)
    expect(refused.ok, action).toBe(false)
    expect(refused.error?.message).toContain(why)
  }
  expect((await act("ask", "Make it huge")).ok).toBe(true)
  const after: [string, unknown[], string][] = [
    ["drop", [7], "can't find step 7"],
    ["correct", [1, "Tiny"], "It takes one of its options: Small and Medium"],
    ["insist", [1], "nobody changed it"],
    ["apply", [], "no step of the plan can run"],
  ]
  for (const [action, args, why] of after) {
    const refused = await act(action, ...args)
    expect(refused.ok, action).toBe(false)
    expect(refused.error?.message).toContain(why)
  }
  expect(screen.getByText("It takes one of its options: Small and Medium. It won't run.")).toBeTruthy()
  expect((await act("correct", 1, "Medium")).ok).toBe(true)
  expect(screen.queryByText(/It won't run/)).toBeNull()
})

test("an agent hears what the model said when it proposes nothing, or why it failed", async () => {
  const { rerender } = render(<Page propose={answering({ unsure: "There is no stock field here." })} />)
  await screen.findByLabelText("What do you want to change?")
  const unsure = await act("ask", "Restock")
  expect(unsure.ok).toBe(false)
  expect(unsure.error?.message).toContain("There is no stock field here.")
  expect(screen.getByText("There is no stock field here.")).toBeTruthy()
  rerender(
    <Page
      propose={() => {
        throw new Error("the server is down")
      }}
    />,
  )
  const failed = await act("ask", "Restock")
  expect(failed.ok).toBe(false)
  expect(screen.getByText("I couldn't get a proposal: the server is down")).toBeTruthy()
})

test("an agent can't answer a destructive step for the person without the app's approval", async () => {
  const erase = vi.fn()
  render(<Page propose={answering({ steps: [{ control: "Erase" }] })} onErase={erase} />)
  await screen.findByLabelText("What do you want to change?")
  await act("ask", "Erase it")
  await act("apply")
  await screen.findByRole("group", { name: "This one is for you to decide" }, slow)
  const yes = { steps: [{ ref: "Yes, do it", action: "press" }] }
  approve = false
  const refused = await agent.act(yes)
  expect(refused.ok).toBe(false)
  expect(erase).not.toHaveBeenCalled()
  approve = true
  expect((await agent.act(yes)).ok).toBe(true)
  await waitFor(() => {
    expect(erase).toHaveBeenCalledTimes(1)
  }, slow)
  approve = false
})

test("a streamed answer shows each step once it's whole, and cancel aborts the model", async () => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>()
  let seen: AbortSignal | undefined
  async function* stream({ signal }: CopilotRequest): AsyncGenerator<CopilotAnswer> {
    seen = signal
    yield { steps: [{ control: "Name", value: "Eva" }] }
    yield { steps: [{ control: "Name", value: "Eva" }, { control: "Si" }] }
    await held
    yield {
      steps: [
        { control: "Name", value: "Eva" },
        { control: "Size", value: "Medium" },
      ],
    }
  }
  render(<Page propose={stream} />)
  fireEvent.input(screen.getByLabelText("What do you want to change?"), { target: { value: "Stream it" } })
  fireEvent.click(screen.getByRole("button", { name: "Propose" }))
  await screen.findByText("Reading the page…", {}, slow)
  await screen.findByRole("button", { name: /^Name.*Eva$/ }, slow)
  expect(screen.queryByText(/Si\b/)).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
  expect(seen?.aborted).toBe(true)
  release()
  expect(await screen.findByLabelText("What do you want to change?")).toBeTruthy()
  expect(field("Name").value).toBe("Ana")
})

test("a server's answers arrive one JSON line at a time, and only steps survive the boundary", async () => {
  const lines = [
    { steps: [{ control: "Name", value: "Eva" }] },
    { steps: [{ value: 1 }, "x", { control: "Size" }], says: 3 },
  ]
  const text = new TextEncoder().encode(lines.map((line) => `${JSON.stringify(line)}\n`).join(""))
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      controller.enqueue(text.slice(0, 20))
      controller.enqueue(text.slice(20))
      controller.close()
    },
  })
  const answers: CopilotAnswer[] = []
  for await (const answer of readAnswerLines(new Response(body))) answers.push(answer)
  expect(answers).toEqual([
    { steps: [{ control: "Name", value: "Eva" }], says: undefined, unsure: undefined },
    { steps: [{ control: "Size" }], says: undefined, unsure: undefined },
  ])
  expect(parseCopilotAnswer("nonsense")).toEqual({})
  expect(copilotAnswerSchema.properties.steps.items.required).toEqual(["control"])
})

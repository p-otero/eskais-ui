import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeAll, expect, test, vi } from "vitest"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"

import { irreversibleSteps, onRow, type PageStep, type SetStep, type StepTarget } from "@/lib/page-step"
import { undoStep } from "@/lib/page-step-act"
import { locate, Place, readingOf } from "@/lib/page-step-locate"
import { createRun, RunAnswer } from "@/lib/page-step-run"
import { watchPerson, type PersonEvent } from "@/lib/page-step-watch"
import { swapWords } from "@/lib/page-step-text"
import { pageStepLabels, plainSentence } from "@/lib/page-step-words"

import { proposeOnCatalog } from "../apps/showcase/src/assistants/catalog-copilot"
import { catalogGuides } from "../apps/showcase/src/assistants/catalog-guides"
import { CatalogScreen } from "../apps/showcase/src/assistants/catalog-screen"
import { SettingsScreen } from "../apps/showcase/src/assistants/settings-screen"
import { ChangeSource } from "@/lib/change-reason"

const anyone = { byPerson: () => true, pressedByPerson: () => true }
const chair = "Nordic chair"
const table = "Oak table"
const form = `Edit ${chair}`

const price = (row: string): StepTarget => ({ component: "inline-edit", label: `Price, ${row}`, row, scope: undefined })
const set = (target: StepTarget, value: unknown, text: string, key = "value"): SetStep => ({
  id: crypto.randomUUID(),
  kind: "set",
  target,
  key,
  value: { kind: "fixed", value, text },
})
const press = (target: StepTarget, rest: object = {}): PageStep => ({
  id: crypto.randomUUID(),
  kind: "press",
  target,
  ...rest,
})

async function openCatalog() {
  render(<CatalogScreen />)
  await screen.findByRole("group", { name: `Price, ${chair}` }, { timeout: 10_000 })
}

// Workaround: a run waits on timers and on React at once, which never ends inside "act".
beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = false
})

vi.setConfig({ testTimeout: 30_000 })

const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

const refuse = () => Promise.resolve(false)

function fastRun() {
  return createRun({ pace: 0, settle: 350 })
}

async function settled(run: ReturnType<typeof createRun>, status: string) {
  await waitFor(
    () => {
      expect({ status: run.get().status, problem: run.get().problem }).toMatchObject({ status })
    },
    { timeout: 12_000 },
  )
}

test("a control is found by its words and its row, and never guessed between two", async () => {
  render(
    <>
      <Switch aria-label="Alerts" />
      <Switch aria-label="Alerts" />
    </>,
  )
  expect(await locate({ component: "switch", label: "Alerts" })).toEqual({ place: Place.ambiguous, count: 2 })
  expect(await locate({ component: "switch", label: "Others" })).toEqual({ place: Place.missing })
})

test("steps run in order on a cell, a list behind a button and a menu that asks", async () => {
  await openCatalog()
  const run = fastRun()
  const steps = [
    set(price(chair), "95", "95,00"),
    set({ component: "select", label: `Status, ${chair}`, row: chair }, "paused", "Paused"),
  ]
  await run.start([{ steps }])
  expect(run.get().status).toBe("done")
  expect(Object.values(run.get().laps[0]!.outcomes).map(({ kind }) => kind)).toEqual(["done", "done"])
  expect(await screen.findByRole("button", { name: `Status, ${chair} Paused` })).toBeTruthy()
  expect(readingOf(await locate(price(chair)))?.value).toBe("95")
})

test("a refusal the server sends later is told, with what is true now", async () => {
  await openCatalog()
  const run = fastRun()
  const running = run.start([{ name: table, steps: [set(price(table), "1", "1,00")] }])
  await settled(run, "stuck")
  expect(run.get().problem).toMatchObject({ kind: "putBack", message: expect.stringContaining("cost") })
  run.answer(RunAnswer.skipLap)
  await running
  expect(run.get().laps[0]?.skipped).toBe(true)
})

test("a value the person changed since the plan stops the step", async () => {
  await openCatalog()
  const run = fastRun()
  const lamp = "Floor lamp"
  const step = set(price(lamp), "135", "135,00")
  const running = run.start([{ steps: [step], expected: { [step.id]: { value: "80", text: "80" } } }])
  await settled(run, "stuck")
  expect(run.get().problem).toMatchObject({ kind: "stale", now: { value: "129" } })
  run.answer(RunAnswer.stop)
  await running
  expect(readingOf(await locate(price(lamp)))?.value).toBe("129")
})

test("a dialog's steps wait for it, and a save that doesn't go through says which field", async () => {
  await openCatalog()
  const scope = "New offer"
  const run = fastRun()
  const running = run.start([
    {
      steps: [
        press({ component: "button", label: "New offer" }),
        set({ component: "input", label: "Name", scope }, "Autumn", "Autumn"),
        press({ component: "button", label: "Create offer", scope }, { closes: true }),
      ],
    },
  ])
  await settled(run, "stuck")
  expect(run.get().problem).toMatchObject({ kind: "stillOpen" })
  run.answer(RunAnswer.stop)
  await running
})

test("the demos' guide and copilot name only controls the offer's dialog has", async () => {
  const scope = "New offer"
  const request = "Prepare a 20% textiles offer that starts next Monday"
  const page = { title: "", path: "", controls: [], presses: [], rows: [] }
  let proposed: string[] = []
  for await (const { steps = [] } of proposeOnCatalog({ request, page, signal: new AbortController().signal }))
    proposed = steps.filter((step) => step.in === scope).map((step) => step.control)
  const guided = catalogGuides
    .flatMap(({ steps }) => steps.map(({ step }) => step.target))
    .filter((target) => target.scope === scope)
    .map(({ label }) => label)
  expect(proposed).toHaveLength(5)
  expect(guided).toHaveLength(5)
  await openCatalog()
  fireEvent.click(screen.getByRole("button", { name: scope }))
  const dialog = within(await screen.findByRole("dialog", { name: scope }))
  await dialog.findByLabelText(/^Name/u)
  const missing = [...proposed, ...guided].filter(
    (name) =>
      dialog.queryAllByLabelText(name, { exact: false }).length === 0 && !dialog.queryByRole("button", { name }),
  )
  expect(missing).toEqual([])
})

test("an action the app marks for a person waits for their answer", async () => {
  await openCatalog()
  const run = fastRun()
  const running = run.start([
    {
      steps: [
        press({ component: "menu", label: `Actions for ${table}`, row: table }, { item: "Delete" }),
        press({ component: "button", label: "Delete", scope: `Delete ${table}?` }, { closes: true }),
      ],
    },
  ])
  await settled(run, "confirming")
  run.answer(RunAnswer.no)
  await running
  expect(screen.getByRole("group", { name: `Price, ${table}` })).toBeTruthy()
})

test("undo puts back only what the run wrote, and a later edit of the person stays", async () => {
  await openCatalog()
  const run = fastRun()
  const [stool, cushion] = ["High stool", "Linen cushion"]
  const steps = [set(price(stool), "70", "70,00"), set(price(cushion), "26", "26,00")]
  await run.start([{ steps }])
  const cell = screen.getByRole("group", { name: `Price, ${cushion}` })
  fireEvent.click(within(cell).getByRole("button"))
  const input = await within(cell).findByRole("textbox")
  fireEvent.change(input, { target: { value: "28" } })
  fireEvent.keyDown(input, { key: "Enter" })
  const { outcomes } = run.get().laps[0]!
  const undone = []
  for (const step of steps) undone.push(await undoStep(step, outcomes[step.id]!, { confirm: refuse }))
  expect(undone.map(({ kind }) => kind)).toEqual(["restored", "kept"])
  expect(readingOf(await locate(price(stool)))?.value).toBe("64")
  expect(readingOf(await locate(price(cushion)))?.value).toBe("28")
})

test("the watcher names presses UI SDK doesn't report, and leaves out the ones a change explains", async () => {
  const events: PersonEvent[] = []
  render(
    <section aria-label="Alerts">
      <Switch aria-label="Email" />
      <Button>Save</Button>
    </section>,
  )
  stops.push(watchPerson((event) => events.push(event), anyone))
  fireEvent.click(screen.getByRole("switch"))
  await vi.waitFor(() => {
    expect(events).toHaveLength(1)
  })
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await vi.waitFor(() => {
    expect(events).toHaveLength(2)
  })
  expect(events).toMatchObject([
    { kind: "set", target: { component: "switch", label: "Email", scope: "Alerts" }, now: { value: true } },
    { kind: "press", target: { component: "button", label: "Save", scope: "Alerts" } },
  ])
})

test("what a saved run writes says it came from an agent, even when a person asked for it", async () => {
  const sources: string[] = []
  render(
    <Switch
      aria-label="Email"
      onCheckedChange={(_, details) => {
        sources.push(details.source)
        if (details.source === ChangeSource.agent) details.cancel()
      }}
    />,
  )
  const run = fastRun()
  const running = run.start([{ steps: [set({ component: "switch", label: "Email" }, true, "", "checked")] }])
  await settled(run, "stuck")
  run.answer(RunAnswer.stop)
  await running
  expect(sources).toEqual(["agent"])
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false")
})

test("a control that changed its kind or left its form is found, or told as moved", async () => {
  render(
    <>
      <section aria-label="Prices">
        <Input aria-label="Price" defaultValue="89" />
      </section>
      <section aria-label="Stock">
        <Input aria-label="Units" defaultValue="4" />
      </section>
    </>,
  )
  expect((await locate({ component: "number-input", label: "Price", scope: "Prices" })).place).toBe(Place.found)
  const moved = await locate({ component: "input", label: "Units", scope: "Prices" })
  expect(moved).toMatchObject({ place: Place.moved, target: { label: "Units", scope: "Stock" } })
})

test("a field in a closed tab is found by its tab's name, and a run opens it", async () => {
  render(<SettingsScreen />)
  const email = { component: "field", label: "Warehouse email", scope: "Warehouse" }
  expect((await locate(email)).place).toBe(Place.hidden)
  const run = fastRun()
  await run.start([{ steps: [set(email, "orders@example.com", "orders@example.com")] }])
  expect(run.get().status).toBe("done")
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Warehouse email" }).value).toBe("orders@example.com")
})

test("what an undo can't take back is known before a run", () => {
  const scope = "New offer"
  const steps = [
    press({ component: "button", label: "New offer" }),
    set({ component: "input", label: "Name", scope }, "Autumn", "Autumn"),
    {
      ...set({ component: "password-input", label: "Key", scope }, "x", ""),
      value: { kind: "variable", name: "Key", secret: true },
    } as const,
    press({ component: "button", label: "Save", scope }, { closes: true }),
  ]
  expect(irreversibleSteps(steps).map(({ target }) => target.label)).toEqual(["Key", "Save"])
})

test("a row's name changes as whole words only", () => {
  expect(swapWords("Price, Oak", "Oak", "Elm")).toBe("Price, Elm")
  expect(swapWords("Oakland, Oak", "Oak", "Elm")).toBe("Oakland, Elm")
})

test("a step moves to another row in its label, its row and its form", () => {
  const step = set({ component: "number-input", label: "Price", scope: form }, 90, "90")
  expect(onRow(step, chair, table).target.scope).toBe(`Edit ${table}`)
  expect(plainSentence(onRow(set(price(chair), "95", "95,00"), chair, table), pageStepLabels)).toBe(
    `Price → 95,00, in ${table}`,
  )
})

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { renderToString } from "react-dom/server"
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest"

import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/ui/password-input"
import { ProcessRecorder, type ProcessRecorderProps } from "@/components/ui/process-recorder"
import type { PageStep, StepTarget } from "@/lib/page-step"
import { createProcessStorage, parseProcess, type ProcessStorage } from "@/lib/process-storage"
import type { RecordedProcess } from "@/lib/recorded-process"

import { CatalogScreen } from "../apps/showcase/src/assistants/catalog-screen"

const anyone = { byPerson: () => true, pressedByPerson: () => true }
const chair = "Nordic chair"
const lamp = "Floor lamp"
const table = "Oak table"

vi.setConfig({ testTimeout: 30_000 })

// Workaround: a run waits on timers and on React at once, which never ends inside "act".
beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = false
})
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  history.replaceState(null, "", "/")
})

function memoryStorage(...processes: RecordedProcess[]) {
  const saved = new Map(processes.map((process) => [process.id, process]))
  return {
    saved,
    list: () => [...saved.values()],
    save: (process) => {
      saved.set(process.id, process)
    },
    remove: (id) => {
      saved.delete(id)
    },
  } satisfies ProcessStorage & { saved: Map<string, RecordedProcess> }
}

const priceOf = (row: string): StepTarget => ({ component: "inline-edit", label: `Price, ${row}`, row })
const page = { path: "/", title: "Catalog" }

function priceProcess(rest: Partial<RecordedProcess> = {}): RecordedProcess {
  const example = { value: "95", text: "95.00" }
  const value = { kind: "variable", name: "Price", example } as const
  const steps: PageStep[] = [{ id: "price", kind: "set", target: priceOf(chair), page, key: "value", value }]
  return { id: "p1", name: "Change price", steps, perRow: true, ...rest }
}

function deleteProcess(): RecordedProcess {
  const steps: PageStep[] = [
    {
      id: "menu",
      kind: "press",
      target: { component: "menu", label: `Actions for ${chair}`, row: chair },
      page,
      item: "Delete",
    },
    {
      id: "yes",
      kind: "press",
      target: { component: "button", label: "Delete", scope: `Delete ${chair}?` },
      page,
      closes: true,
    },
  ]
  return { id: "p2", name: "Delete products", steps, perRow: true }
}

async function openCatalog(props: ProcessRecorderProps = {}) {
  const view = render(
    <>
      <CatalogScreen />
      <ProcessRecorder detection={anyone} {...props} />
    </>,
  )
  await screen.findByRole("group", { name: `Price, ${chair}` }, { timeout: 10_000 })
  return view
}

const panel = () => within(document.querySelector<HTMLElement>("[data-slot=page-assistant-panel]")!)
const shown = <T,>(find: (view: ReturnType<typeof panel>) => T) => waitFor(() => find(panel()), { timeout: 12_000 })
const press = async (name: string | RegExp) => {
  fireEvent.click(await shown((view) => view.getAllByRole("button", { name })[0]!))
}
const heard = (words: RegExp) => shown((view) => view.getByText(words, { selector: "output" }))

async function changePrice(row: string, price: string) {
  const cell = screen.getByRole("group", { name: `Price, ${row}` })
  fireEvent.click(within(cell).getByRole("button"))
  const input = await within(cell).findByRole("textbox")
  fireEvent.change(input, { target: { value: price } })
  fireEvent.keyDown(input, { key: "Enter" })
}

const priceIn = (row: string) => screen.getByRole("group", { name: `Price, ${row}` }).textContent

test("a person records a task, checks it and repeats it on other rows with other values", async () => {
  const storage = memoryStorage()
  await openCatalog({ storage })
  await press("Record a process")
  await changePrice(chair, "95")
  await heard(/95/)
  await press("Finish")
  await press(/^Change Price/)
  fireEvent.click(panel().getByRole("checkbox", { name: "Ask each time" }))
  await press("Save process")
  await press(/^Run Change price/)
  expect([...storage.saved.values()]).toMatchObject([{ name: "Change price", perRow: true }])

  for (const row of [lamp, table]) fireEvent.click(await shown((view) => view.getByRole("checkbox", { name: row })))
  for (const [row, price] of [
    [lamp, "131"],
    [table, "425"],
  ] as const) {
    fireEvent.input(panel().getByRole("textbox", { name: `Price for ${row}` }), { target: { value: price } })
  }
  await press("Run on 2 rows")
  await press("Undo")
  await shown((view) => view.getByRole("list", { name: "What was undone" }))
  await waitFor(() => {
    expect(priceIn(lamp)).toContain("129")
  })
  expect([...storage.saved.values()][0]?.lastRun).toMatchObject({ ok: true })
})

test("a destructive process asks in every row, and a no leaves that row alone", async () => {
  await openCatalog({ storage: memoryStorage(deleteProcess()) })
  await press("Run Delete products")
  expect(panel().getByText(/not what these do/)).toBeTruthy()
  for (const row of [lamp, table]) fireEvent.click(await shown((view) => view.getByRole("checkbox", { name: row })))
  await press("Run on 2 rows")
  for (const _ of [lamp, table]) {
    const question = await shown((view) => view.getByRole("group", { name: "This one is for you to decide" }))
    fireEvent.click(within(question).getByRole("button", { name: "No, skip it" }))
    await waitFor(() => {
      expect(question.isConnected).toBe(false)
    })
  }
  await shown((view) => view.getByText(/unfinished|left out/))
  expect(priceIn(lamp)).toBeTruthy()
  expect(priceIn(table)).toBeTruthy()
})

test("a password, a private field and a hidden one leave nothing in the recording or the storage", async () => {
  const storage = memoryStorage()
  render(
    <>
      <section aria-label="Account">
        <Field>
          <FieldLabel>Access key</FieldLabel>
          <PasswordInput />
        </Field>
        <div data-agent-secret>
          <Input aria-label="Account number" />
        </div>
        <div data-agent-hidden>
          <Input aria-label="Salary" />
        </div>
        <Input aria-label="Nickname" />
      </section>
      <ProcessRecorder detection={anyone} storage={storage} />
    </>,
  )
  await press("Record a process")
  for (const [name, value] of [
    ["Access key", "hunter2"],
    ["Account number", "ES7712"],
    ["Salary", "91234"],
    ["Nickname", "Ada"],
  ] as const) {
    const input = screen.getByLabelText(name, { selector: "input" })
    fireEvent.input(input, { target: { value } })
    fireEvent.blur(input)
  }
  await heard(/Ada/)
  await press("Finish")
  await press("Save process")
  await waitFor(() => {
    expect(storage.saved.size).toBe(1)
  })
  const kept = JSON.stringify([...storage.saved.values()])
  for (const secret of ["hunter2", "ES7712", "91234", "Salary"]) expect(kept).not.toContain(secret)
  expect(kept).toContain("Ada")
  expect([...storage.saved.values()][0]?.steps).toMatchObject([
    { target: { label: "Access key" }, value: { kind: "variable", secret: true } },
    { target: { label: "Account number" }, value: { kind: "variable", secret: true } },
    { target: { label: "Nickname" }, value: { kind: "fixed" } },
  ])
})

test("the browser's storage reads an older format and keeps what it can't read", () => {
  const old = { ...priceProcess(), steps: priceProcess().steps.map(({ page: _, ...step }) => step), start: page }
  const strange = { id: "future", shape: "unknown" }
  localStorage.setItem("process-recorder", JSON.stringify([old, strange]))
  const storage = createProcessStorage()
  expect(storage.list()).toMatchObject([{ id: "p1", steps: [{ page }] }])
  storage.save({ ...priceProcess(), name: "New name" })
  expect(storage.list().map(({ name }) => name)).toEqual(["New name"])
  expect(localStorage.getItem("process-recorder")).toContain("future")
  storage.remove("p1")
  expect(storage.list()).toEqual([])
  localStorage.setItem("process-recorder", "{not json")
  expect(storage.list()).toEqual([])
})

test("a process with a step it can't read isn't offered, and a secret's value is dropped", () => {
  const [step] = priceProcess().steps
  expect(parseProcess({ ...priceProcess(), steps: [step, { id: "x", kind: "dance" }] })).toBeUndefined()
  const leaked = { ...step, value: { kind: "fixed", value: "hunter2", text: "hunter2", secret: true } }
  const read = parseProcess({ ...priceProcess(), steps: [leaked] })
  expect(read?.steps[0]).toMatchObject({ value: { kind: "variable", secret: true } })
  expect(JSON.stringify(read)).not.toContain("hunter2")
})

test("a storage that fails says so, and the review stays with what was recorded", async () => {
  const full = { ...memoryStorage(), save: () => Promise.reject(new Error("The account is full.")) }
  await openCatalog({ storage: full })
  await press("Record a process")
  await changePrice("High stool", "66")
  await heard(/66/)
  await press("Finish")
  await press("Save process")
  expect(await shown((view) => view.getByText(/The account is full/))).toBeTruthy()
  expect(panel().getByRole("button", { name: "Save process" })).toBeTruthy()
})

test("a process of another screen offers to go there, through the app's router, and waits there", async () => {
  const elsewhere = { path: "/settings", title: "Settings" }
  const process = priceProcess()
  const onNavigate = vi.fn((href: string) => {
    history.pushState(null, "", href)
  })
  const storage = memoryStorage({ ...process, steps: process.steps.map((step) => ({ ...step, page: elsewhere })) })
  await openCatalog({ storage, onNavigate })
  await press("Run Change price")
  fireEvent.click(await shown((view) => view.getByRole("link", { name: /Settings/ })))
  expect(onNavigate).toHaveBeenCalledOnce()
  expect(await shown((view) => view.getByText(/Tick rows/))).toBeTruthy()
})

test("the keyboard stays in the panel when a step takes its button away", async () => {
  await openCatalog({ storage: memoryStorage() })
  const record = await shown((view) => view.getByRole("button", { name: "Record a process" }))
  record.focus()
  fireEvent.click(record)
  await waitFor(() => {
    expect(document.activeElement).not.toBe(document.body)
  })
  expect(document.activeElement?.closest("[data-page-assistant]")).toBeTruthy()
})

test("an agent runs a process by name, and hears why one can't run", async () => {
  await openCatalog({ storage: memoryStorage(priceProcess()) })
  await shown((view) => view.getByText("Change price"))
  const agent = createAgent()
  const act = (action: string, ...args: unknown[]) => agent.act({ steps: [{ ref: "My processes", action, args }] })
  const refusals: [string, unknown[], string][] = [
    ["finish", [], "nothing is being recorded"],
    ["pause", [], "no process is running"],
    ["undo", [], "no run has just ended"],
    ["run", ["Send invoices"], `can't find a process called "Send invoices"`],
    ["run", ["Change price", { rows: [chair] }], `needs a value for "Price"`],
    ["run", ["Change price", { rows: ["Moon"], values: { Price: "1" } }], `can't find the row "Moon"`],
    ["run", ["Change price", "all"], "takes { rows: [row], values: { name: value } }"],
  ]
  for (const [action, args, why] of refusals) {
    const refused = await act(action, ...args)
    expect(refused.ok, action).toBe(false)
    expect(refused.error?.message).toContain(why)
  }
  expect((await act("run", "Change price", { rows: [lamp], values: { Price: "132" } })).ok).toBe(true)
  await shown((view) => view.getByRole("button", { name: "Undo" }))
  expect(priceIn(lamp)).toContain("132")
})

test("every text is the app's to change, and the server renders nothing of it", async () => {
  expect(renderToString(<ProcessRecorder />)).toBe("")
  render(<ProcessRecorder storage={memoryStorage()} labels={{ record: "Grabar un proceso", fold: "Plegar" }} />)
  expect(await shown((view) => view.getByRole("button", { name: "Grabar un proceso" }))).toBeTruthy()
  expect(panel().getByRole("button", { name: "Plegar" })).toBeTruthy()
})

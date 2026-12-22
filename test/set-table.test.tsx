import { act, fireEvent, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { StrictMode, useSyncExternalStore } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, expect, test, vi } from "vitest"

import {
  SetTable,
  type SetTableChangeDetails,
  type SetTableColumn,
  type SetTableSet,
  type SetTableText,
} from "@/components/ui/set-table"

import { axeViolations } from "./axe"
import { isOnPage } from "./agent-snapshot"
import { ChangeSource } from "@/lib/change-reason"

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

const text: SetTableText = {
  set: "Set",
  done: "Done",
  row: ({ number, kind }) => (kind === undefined ? `Set ${String(number)}` : `Set ${String(number)}, ${kind}`),
  cell: (row, column) => `${row}, ${column.toLowerCase()}`,
  complete: (row) => `${row}, done`,
  previous: (value) => `Previous: ${value}`,
  repeat: "Repeat previous",
  increase: (cell) => `Increase ${cell}`,
  decrease: (cell) => `Decrease ${cell}`,
  add: "Add set",
  remove: (row) => `Remove ${row}`,
  removeConfirm: "Deletes one row and its values",
  removed: (row) => `${row} removed`,
  undo: "Undo",
  added: (row) => `${row} added`,
  restored: (row) => `${row} is back`,
  missing: (row, columns) => `${row} needs ${columns.join(", ")}`,
  unreadable: (cell, example) => `${cell}: enter a number like ${example}`,
}

const columns: SetTableColumn[] = [
  { id: "weight", label: "Weight", unit: "kg", min: 0, max: 500, step: 2.5 },
  { id: "reps", label: "Reps", min: 0, max: 100, inputMode: "numeric" },
  { id: "effort", label: "Effort", min: 1, max: 10, step: 0.5, optional: true },
]

const set = (id: string, weight: number | null, reps: number | null, rest: Partial<SetTableSet> = {}): SetTableSet => ({
  id,
  values: { weight, reps, effort: null },
  done: false,
  ...rest,
})

const initial = [
  set("a", 60, 10, { done: true }),
  set("b", 62.5, 8, { previous: { weight: 60, reps: 9 } }),
  set("c", null, null, { previous: { weight: 60, reps: 8, effort: 8 } }),
]

type Change = { sets: SetTableSet[]; reason: string; id: string }

type Update = (sets: SetTableSet[]) => SetTableSet[]

const listeners = new Set<() => void>()
const live = {
  sets: initial,
  set(update: Update) {
    live.sets = update(live.sets)
    for (const listener of listeners) listener()
  },
}
const read = () => live.sets
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function Demo({
  onChange,
  refuse,
  ...props
}: {
  onChange?: (change: Change) => void
  refuse?: (details: SetTableChangeDetails) => boolean
  locale?: string
  columns?: SetTableColumn[]
}) {
  const sets = useSyncExternalStore(subscribe, read, read)
  return (
    <SetTable
      label="Bench press"
      sets={sets}
      columns={columns}
      kinds={{ warm: "Warm-up" }}
      locale="en"
      text={text}
      createSet={(previous) => ({ ...set(`new-${String(sets.length)}`, null, null), values: { ...previous?.values } })}
      onSetsChange={(next, details) => {
        if (refuse?.(details)) {
          details.cancel()
          return
        }
        onChange?.({ sets: next, reason: details.reason, id: details.id })
        live.set(() => next)
      }}
      {...props}
    />
  )
}

const cell = (name: string) => screen.getByRole<HTMLInputElement>("textbox", { name })
const tick = (name: string) => screen.getByRole("checkbox", { name })
const current = () => document.querySelector("[data-current]")?.querySelector("th")?.textContent
const button = (name: string) => screen.getByRole("button", { name })
const heard = (message: string) => vi.waitFor(() => expect(document.body.textContent).toContain(message))

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })
}

afterEach(() => {
  live.sets = initial
  approve = false
  setHidden(false)
})

test("a table read row by row: the set, its cells named by row and column, then done", async () => {
  live.sets = [set("a", 60, 10, { kind: "warm" }), ...initial.slice(1)]
  const { container } = render(
    <main>
      <Demo />
    </main>,
  )
  const rows = screen.getAllByRole("row")
  expect(within(rows[0]!).getAllByRole("columnheader")[1]?.textContent).toBe("Weightkg")
  expect(within(rows[1]!).getByRole("rowheader").textContent).toContain("Set 1, Warm-up")
  const controls = rows[1]!.querySelectorAll("input:not([type=hidden]):not([type=checkbox]), [role=checkbox]")
  expect([...controls].map((control) => control.getAttribute("aria-label"))).toEqual([
    "Set 1, Warm-up, weight",
    "Set 1, Warm-up, reps",
    "Set 1, Warm-up, effort",
    "Set 1, Warm-up, done",
  ])
  const weight = cell("Set 2, weight")
  expect(weight.value).toBe("62.5")
  expect(weight.inputMode).toBe("decimal")
  expect(cell("Set 2, reps").inputMode).toBe("numeric")
  expect(document.getElementById(weight.getAttribute("aria-describedby")!)?.textContent).toContain("Previous: 60 kg")
  expect(await axeViolations(container)).toEqual([])
})

test("typing stays a draft until focus leaves the table or moves to another cell", async () => {
  const user = userEvent.setup({ delay: null })
  const onChange = vi.fn()
  render(<Demo onChange={onChange} />)
  await user.click(cell("Set 2, weight"))
  await user.keyboard("65")
  expect(onChange).not.toHaveBeenCalled()
  await user.tab()
  expect(onChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ reason: "edit", id: "b" }))
  expect(live.sets[1]?.values).toEqual({ weight: 65, reps: 8, effort: null })
  expect(live.sets).toHaveLength(3)
})

test("values don't snap to the step; out of bounds they end at the bound; text that isn't a number goes back", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Demo />)
  await user.click(cell("Set 2, weight"))
  await user.keyboard("61{Enter}")
  expect(live.sets[1]?.values.weight).toBe(61)
  await user.keyboard("{Control>}a{/Control}900{Enter}")
  expect(cell("Set 2, weight").value).toBe("500")
  await user.keyboard("{Control>}a{/Control}x{Enter}")
  expect(cell("Set 2, weight").value).toBe("500")
  await user.keyboard("{Control>}a{/Control}70{Escape}")
  expect(cell("Set 2, weight").value).toBe("500")
  await user.keyboard("{Control>}a{/Control}{Delete}{Enter}")
  expect(live.sets[1]?.values.weight).toBeNull()
})

test("pressing done commits the draft in the same single change", async () => {
  const user = userEvent.setup({ delay: null })
  const onChange = vi.fn()
  render(<Demo onChange={onChange} />)
  await user.click(cell("Set 2, weight"))
  await user.keyboard("65")
  await user.click(tick("Set 2, done"))
  expect(onChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ reason: "done", id: "b" }))
  expect(live.sets[1]).toMatchObject({ done: true, values: { weight: 65 } })
  await settle()
  expect(onChange).toHaveBeenCalledTimes(1)
})

test("add, remove and repeat also take the draft with them, and so does done from the keyboard", async () => {
  const user = userEvent.setup({ delay: null })
  const changes: Change[] = []
  render(<Demo onChange={(change) => changes.push(change)} />)
  await user.click(cell("Set 1, weight"))
  await user.keyboard("41")
  await user.click(button("Add set"))
  await user.click(cell("Set 1, weight"))
  await user.keyboard("42")
  await user.click(button("Remove Set 1"))
  await user.click(button("Undo"))
  expect(live.sets[0]?.values.weight).toBe(42)
  await user.click(cell("Set 2, effort"))
  await user.keyboard("7")
  await user.click(button("Repeat previous"))
  expect(live.sets[1]?.values).toEqual({ weight: 60, reps: 9, effort: 7 })
  await user.click(cell("Set 2, effort"))
  await user.keyboard("9{Tab}{ }")
  expect(live.sets[1]).toMatchObject({ done: true, values: { effort: 9 } })
  expect(changes.map(({ reason }) => reason)).toEqual(["add", "remove", "undo", "repeat", "done"])
  expect(changes[0]?.sets[0]?.values.weight).toBe(41)
})

test("a press that ends elsewhere still commits the draft once focus has left", async () => {
  const user = userEvent.setup({ delay: null })
  const onChange = vi.fn()
  render(<Demo onChange={onChange} />)
  await user.click(cell("Set 2, weight"))
  await user.keyboard("65")
  fireEvent.pointerDown(tick("Set 2, done"))
  act(() => cell("Set 2, weight").blur())
  expect(onChange).not.toHaveBeenCalled()
  fireEvent.pointerUp(document.body)
  await settle()
  expect(onChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ reason: "edit" }))
})

test("unmounting during a press stops listening for its end", async () => {
  const user = userEvent.setup({ delay: null })
  const onChange = vi.fn()
  const { unmount } = render(<Demo onChange={onChange} />)
  await user.click(cell("Set 2, weight"))
  fireEvent.pointerDown(tick("Set 2, done"))
  unmount()
  await settle()
  const timers = vi.spyOn(globalThis, "setTimeout")
  fireEvent.pointerUp(document.body)
  expect(timers).not.toHaveBeenCalled()
})

test.each([false, true])(
  "unmounting with a draft emits edit once (StrictMode %s), and without one nothing",
  async (strict) => {
    const user = userEvent.setup({ delay: null })
    const onChange = vi.fn()
    const wrapper = strict ? StrictMode : undefined
    const first = render(<Demo onChange={onChange} />, { wrapper })
    await user.click(cell("Set 2, weight"))
    await user.keyboard("65")
    first.unmount()
    expect(onChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ reason: "edit", id: "b" }))
    expect(onChange.mock.calls[0]?.[0].sets[1].values.weight).toBe(65)
    onChange.mockClear()
    render(<Demo onChange={onChange} />, { wrapper }).unmount()
    expect(onChange).not.toHaveBeenCalled()
  },
)

test("pagehide and a hidden page commit the draft without a blur, once", async () => {
  const user = userEvent.setup({ delay: null })
  const onChange = vi.fn()
  render(<Demo onChange={onChange} />)
  await user.click(cell("Set 2, weight"))
  await user.keyboard("65")
  setHidden(true)
  act(() => void document.dispatchEvent(new Event("visibilitychange")))
  act(() => void window.dispatchEvent(new Event("pagehide")))
  expect(onChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ reason: "edit" }))
  setHidden(false)
  await user.keyboard("{Control>}a{/Control}66")
  act(() => void window.dispatchEvent(new Event("pagehide")))
  expect(live.sets[1]?.values.weight).toBe(66)
})

test("a change from outside keeps the draft of another cell, and the draft lands on the newer list", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Demo />)
  await user.click(cell("Set 2, weight"))
  await user.keyboard("65")
  act(() => live.set((sets) => sets.map((item) => ({ ...item, values: { ...item.values, reps: 12 } }))))
  expect(cell("Set 2, weight").value).toBe("65")
  expect(cell("Set 2, reps").value).toBe("12")
  await user.keyboard("{Enter}")
  expect(live.sets[1]?.values).toEqual({ weight: 65, reps: 12, effort: null })
})

test("the same cell changed outside: an untouched cell follows it, a draft wins when it's committed", async () => {
  const user = userEvent.setup({ delay: null })
  const onChange = vi.fn()
  render(<Demo onChange={onChange} />)
  const outside = (weight: number) =>
    act(() =>
      live.set((sets) =>
        sets.map((item) => (item.id === "b" ? { ...item, values: { ...item.values, weight } } : item)),
      ),
    )
  await user.click(cell("Set 2, weight"))
  outside(70)
  expect(cell("Set 2, weight").value).toBe("70")
  await user.keyboard("{Control>}a{/Control}65")
  outside(80)
  expect(cell("Set 2, weight").value).toBe("65")
  await user.keyboard("{Enter}")
  expect(live.sets[1]?.values.weight).toBe(65)
  onChange.mockClear()
  await user.keyboard("{Control>}a{/Control}66")
  outside(66)
  await user.keyboard("{Enter}")
  expect(onChange).not.toHaveBeenCalled()
})

test("a draft whose set was removed outside is dropped", async () => {
  const user = userEvent.setup({ delay: null })
  const onChange = vi.fn()
  render(<Demo onChange={onChange} />)
  await user.click(cell("Set 2, weight"))
  await user.keyboard("65")
  act(() => live.set((sets) => sets.filter((item) => item.id !== "b")))
  await user.click(cell("Set 1, weight"))
  expect(onChange).not.toHaveBeenCalled()
  expect(live.sets.map((item) => item.id)).toEqual(["a", "c"])
})

test("done sets stay editable and can be un-done; a set missing a value says which and takes focus there", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Demo />)
  await user.click(cell("Set 1, reps"))
  await user.keyboard("{Control>}a{/Control}11{Enter}")
  expect(live.sets[0]).toMatchObject({ done: true, values: { reps: 11 } })
  await user.click(tick("Set 1, done"))
  expect(live.sets[0]?.done).toBe(false)
  await user.click(tick("Set 3, done"))
  expect(live.sets[2]?.done).toBe(false)
  expect(tick("Set 3, done").getAttribute("aria-checked")).toBe("false")
  expect(document.activeElement).toBe(cell("Set 3, weight"))
  expect(cell("Set 3, weight").getAttribute("aria-invalid")).toBe("true")
  expect(cell("Set 3, effort").getAttribute("aria-invalid")).toBeNull()
  await heard("Set 3 needs Weight, Reps")
})

test("the step buttons work on the row's cell, by its step, one change per press; an empty cell starts from last time", async () => {
  const user = userEvent.setup({ delay: null })
  const onChange = vi.fn()
  render(<Demo onChange={onChange} />)
  expect(button("Increase Set 2, weight")).toBeTruthy()
  await user.click(button("Increase Set 2, weight"))
  expect(live.sets[1]?.values.weight).toBe(65)
  expect(onChange).toHaveBeenCalledTimes(1)
  await user.click(cell("Set 3, weight"))
  await user.click(button("Decrease Set 3, weight"))
  expect(live.sets[2]?.values.weight).toBe(57.5)
  expect(document.activeElement).toBe(cell("Set 3, weight"))
  await user.keyboard("{ArrowUp}{Enter}")
  expect(live.sets[2]?.values.weight).toBe(60)
})

test("the tools show under the first set to do until another is edited", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Demo />)
  expect(current()).toContain("Set 2")
  await user.click(cell("Set 1, weight"))
  expect(current()).toContain("Set 1")
  await user.click(tick("Set 2, done"))
  expect(current()).toContain("Set 3")
})

test("undo puts only that row back into the current list, after its former previous neighbour", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Demo />)
  await user.click(button("Remove Set 2"))
  expect(live.sets.map((item) => item.id)).toEqual(["a", "c"])
  expect(document.activeElement).toBe(button("Undo"))
  await heard("Set 2 removed")
  act(() => live.set((sets) => [set("z", 1, 1), ...sets.map((item) => ({ ...item, done: true }))]))
  await user.click(button("Undo"))
  expect(live.sets.map((item) => item.id)).toEqual(["z", "a", "b", "c"])
  expect(live.sets.map((item) => item.done)).toEqual([false, true, false, true])
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull()
  expect(document.activeElement).toBe(tick("Set 3, done"))
  await heard("Set 3 is back")
})

test("undo without its former neighbours: before the next one, else in its place", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Demo />)
  await user.click(button("Remove Set 2"))
  act(() => live.set((sets) => [set("z", 1, 1), ...sets.filter((item) => item.id !== "a")]))
  await user.click(button("Undo"))
  expect(live.sets.map((item) => item.id)).toEqual(["z", "b", "c"])
  await user.click(button("Remove Set 1"))
  act(() => live.set(() => []))
  await user.click(button("Undo"))
  expect(live.sets.map((item) => item.id)).toEqual(["z"])
})

test("the offer goes away with the next change, and when the set is already back", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Demo />)
  await user.click(button("Remove Set 2"))
  await user.click(tick("Set 1, done"))
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull()
  await user.click(button("Remove Set 1"))
  expect(button("Undo")).toBeTruthy()
  act(() => live.set((sets) => [set("a", 1, 1), ...sets]))
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull()
  act(() => live.set((sets) => sets.slice(1)))
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull()
})

test("add appends what createSet makes; the keyboard's press moves focus to its first cell", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Demo />)
  button("Add set").focus()
  await user.keyboard("{Enter}")
  expect(live.sets).toHaveLength(4)
  expect(document.activeElement).toBe(cell("Set 4, weight"))
  await heard("Set 4 added")
})

test.each([
  ["es-ES", "62,5", 62.5],
  ["es-ES", "62.5", 62.5],
  ["es-ES", "1.500", 1500],
  ["en", "62,5", 62.5],
  ["en", "62.5", 62.5],
  ["en", "62.", 62],
])("in %s, typing %s is %d", async (locale, typed, value) => {
  const user = userEvent.setup({ delay: null })
  const wide = [{ id: "weight", label: "Weight" }]
  render(<Demo locale={locale} columns={wide} />)
  await user.click(cell("Set 2, weight"))
  await user.keyboard(`{Control>}a{/Control}${typed}{Enter}`)
  expect(live.sets[1]?.values.weight).toBe(value)
})

test.each([
  ["es-ES", "6.2", 6.2],
  ["en", "1,234", 1234],
  ["de-CH", "1,5", 1.5],
  ["fr-FR", "1 234,5", 1234.5],
])("in %s, %s reads with the same rule as NumberInput: %d", async (locale, typed, value) => {
  const user = userEvent.setup({ delay: null })
  render(<Demo locale={locale} columns={[{ id: "weight", label: "Weight" }]} />)
  await user.click(cell("Set 2, weight"))
  await user.keyboard(`{Control>}a{/Control}${typed}{Enter}`)
  expect(live.sets[1]?.values.weight).toBe(value)
})

test.each([
  ["fr-FR", "1.234"],
  ["de-CH", "1,234"],
  ["es-ES", "12.34.5"],
])(
  "in %s, %s could be two numbers or none: it stays as typed and invalid, and the set can't be done",
  async (locale, typed) => {
    const user = userEvent.setup({ delay: null })
    const onChange = vi.fn()
    render(<Demo locale={locale} onChange={onChange} columns={[{ id: "weight", label: "Weight" }]} />)
    await user.click(cell("Set 2, weight"))
    await user.keyboard(`{Control>}a{/Control}${typed}{Enter}`)
    expect(onChange).not.toHaveBeenCalled()
    expect(live.sets[1]?.values.weight).toBe(62.5)
    expect(cell("Set 2, weight").value).toBe(typed)
    expect(cell("Set 2, weight").getAttribute("aria-invalid")).toBe("true")
    await heard("Set 2, weight: enter a number like")

    await user.click(tick("Set 2, done"))
    expect(live.sets[1]?.done).toBe(false)
    await heard("Set 2 needs Weight")
    expect(cell("Set 2, weight").value).toBe(typed)

    await user.click(cell("Set 2, weight"))
    await user.keyboard("{Control>}a{/Control}70{Enter}")
    expect(live.sets[1]?.values.weight).toBe(70)
    expect(cell("Set 2, weight").getAttribute("aria-invalid")).toBeNull()
  },
)

test("pressing done while the cell's draft is ambiguous keeps the draft and leaves the set to do", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Demo locale="fr-FR" columns={[{ id: "weight", label: "Weight" }]} />)
  await user.click(cell("Set 2, weight"))
  await user.keyboard("{Control>}a{/Control}1.234")
  await user.click(tick("Set 2, done"))
  expect(live.sets[1]).toMatchObject({ done: false, values: { weight: 62.5 } })
  expect(cell("Set 2, weight").value).toBe("1.234")
  expect(cell("Set 2, weight").getAttribute("aria-invalid")).toBe("true")
})

test("an agent's setValue reads text with the same rule, refuses ambiguous text, and clears an unreadable cell", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Demo locale="fr-FR" columns={[{ id: "weight", label: "Weight" }]} />)
  await user.click(cell("Set 2, weight"))
  await user.keyboard("{Control>}a{/Control}1.234{Enter}")
  await settle()
  const refused = await act(() =>
    agent.act({ steps: [{ ref: "Bench press", action: "setValue", args: [2, "Weight", "1.234"] }] }),
  )
  expect(refused.ok).toBe(false)
  const done = await act(() =>
    agent.act({ steps: [{ ref: "Bench press", action: "setValue", args: [2, "Weight", "6.5"] }] }),
  )
  expect(done.ok, done.error?.message).toBe(true)
  expect(live.sets[1]?.values.weight).toBe(6.5)
  expect(cell("Set 2, weight").getAttribute("aria-invalid")).toBeNull()
  expect(cell("Set 2, weight").value).toBe("6,5")
})

test("a cell shows the locale's decimal separator", () => {
  render(<Demo locale="es-ES" />)
  expect(cell("Set 2, weight").value).toBe("62,5")
})

test("two changes in one tick: the second one is built on the first", async () => {
  const changes: Change[] = []
  render(<Demo onChange={(change) => changes.push(change)} />)
  fireEvent.click(tick("Set 2, done"))
  fireEvent.click(tick("Set 1, done"))
  expect(live.sets.map((item) => item.done)).toEqual([false, true, false])
})

test("hydrates without a mismatch, and formats in the page's locale after", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  const container = document.createElement("div")
  document.body.append(container)
  container.innerHTML = renderToString(<Demo locale={undefined} />)
  expect(container.querySelector("input")?.getAttribute("value")).toBe("60")
  document.documentElement.lang = "es"
  const root = await act(async () => hydrateRoot(container, <Demo locale={undefined} />))
  expect(within(container).getByRole<HTMLInputElement>("textbox", { name: "Set 2, weight" }).value).toBe("62,5")
  expect(error).not.toHaveBeenCalled()
  document.documentElement.lang = ""
  act(() => root.unmount())
  container.remove()
  error.mockRestore()
})

test("an agent sets, completes, repeats, adds, removes after a person confirms, and undoes", async () => {
  render(<Demo />)
  await settle()
  const components = agent.snapshot().filter(isOnPage)
  for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  const table = components.find((entry) => entry.component === "set-table")
  expect(table?.label).toBe("Bench press")
  expect(table?.actions).toEqual(["setValue", "complete", "add", "undo", "repeat"])
  const run = (ref: string, action: string, ...args: unknown[]) =>
    act(() => agent.act({ steps: [{ ref, action, args }] }))
  const removal = "Deletes one row"

  expect((await run("Bench press", "setValue", "Set 2", "Weight", 70)).ok).toBe(true)
  expect(live.sets[1]?.values.weight).toBe(70)
  expect((await run("Bench press", "complete", "Set 2")).ok).toBe(true)
  expect(live.sets[1]?.done).toBe(true)
  expect((await run("Bench press", "repeat", "Set 3")).ok).toBe(true)
  expect(live.sets[2]?.values).toEqual({ weight: 60, reps: 8, effort: 8 })
  expect((await run("Bench press", "add")).ok).toBe(true)
  expect(live.sets).toHaveLength(4)

  expect((await run(removal, "remove", "Set 2")).ok).toBe(false)
  expect(live.sets).toHaveLength(4)
  approve = true
  expect((await run(removal, "remove", "Set 2")).ok).toBe(true)
  expect(live.sets.map((item) => item.id)).toEqual(["a", "c", "new-3"])
  expect((await run("Bench press", "undo")).ok).toBe(true)
  expect(live.sets.map((item) => item.id)).toEqual(["a", "b", "c", "new-3"])
})

const fails = async (ref: string, action: string, args: unknown[], message: string) => {
  const result = await act(() => agent.act({ steps: [{ ref, action, args }] }))
  expect(result.ok, `${action} ${JSON.stringify(args)}`).toBe(false)
  expect(result.error?.message).toContain(message)
}

test("an agent's refused or unavailable action fails with why", async () => {
  approve = true
  render(<Demo refuse={(details) => details.source === ChangeSource.agent} />)
  await settle()
  await fails("Bench press", "setValue", ["Set 2", "Weight", 70], "setValue was refused by the app.")
  await fails("Bench press", "complete", ["Set 2"], "complete was refused by the app.")
  await fails("Bench press", "repeat", ["Set 2"], "repeat was refused by the app.")
  await fails("Bench press", "add", [], "add was refused by the app.")
  await fails("Deletes one row", "remove", ["Set 2"], "remove was refused by the app.")
  await fails("Bench press", "undo", [], "undo isn't available: no removed set to bring back")
  await fails("Bench press", "setValue", ["Set 9", "Weight", 70], 'setValue has no set "Set 9"')
  await fails("Bench press", "setValue", ["Set 2", "Speed", 70], 'setValue has no column "Speed"')
  await fails("Bench press", "setValue", ["Set 2", "Weight", 900], "setValue takes 0 to 500 for Weight")
  await fails("Bench press", "complete", ["Set 3"], "complete isn't available: Set 3 needs Weight, Reps")
  expect(live.sets).toEqual(initial)
})

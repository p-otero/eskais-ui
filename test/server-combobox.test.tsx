import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { expect, test, vi } from "vitest"

import { Field, FieldLabel } from "@/components/ui/field"
import { ServerCombobox } from "@/components/ui/server-combobox"
import { arraySource } from "@/lib/array-source"

import { axeViolations } from "./axe"

const agent = createAgent()

type Person = { id: string; name: string }

const people: Person[] = Array.from({ length: 45 }, (_, index) => ({
  id: `p${String(index + 1)}`,
  name: `${["Ada", "Grace", "Alan", "Edsger", "Barbara"][index % 5] ?? "Ada"} ${String(index + 1)}`,
}))

function peopleSource(options: Parameters<typeof arraySource<Person, { q?: string }>>[1] = {}) {
  return arraySource<Person, { q?: string }>(people, { search: { fields: ["name"] }, ...options })
}

function Single({
  source,
  onValueChange,
}: {
  source: ReturnType<typeof peopleSource>
  onValueChange?: (v: string | null) => void
}) {
  const [value, setValue] = useState<string | null>(null)
  return (
    <Field>
      <FieldLabel>Owner</FieldLabel>
      <ServerCombobox
        source={source}
        getLabel={(person) => person.name}
        value={value}
        onValueChange={(next) => {
          setValue(next)
          onValueChange?.(next)
        }}
        pageSize={10}
        debounce={50}
      />
    </Field>
  )
}

function optionNames() {
  return screen.queryAllByRole("option").map((option) => option.textContent)
}

test("loads the first page and searches on the server once typing pauses", async () => {
  const user = userEvent.setup({ delay: null })
  const source = peopleSource({ delay: 20 })
  const fetchPage = vi.spyOn(source, "fetchPage")
  const onValueChange = vi.fn()
  render(<Single source={source} onValueChange={onValueChange} />)
  await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(1))
  await user.click(screen.getByRole("button", { name: "Show options" }))
  await waitFor(() => expect(optionNames()).toHaveLength(10))

  const input = screen.getByRole("combobox", { name: "Owner" })
  await user.clear(input)
  await user.type(input, "Gra")
  await waitFor(() => expect(optionNames().every((name) => name?.startsWith("Grace"))).toBe(true))
  const searches = fetchPage.mock.calls.filter((call) => call[0].filter.q !== undefined)
  expect(searches.at(-1)?.[0]).toMatchObject({ filter: { q: "Gra" }, size: 10, position: { page: 1 } })
  expect(searches.length).toBeLessThanOrEqual(2)

  await user.click(screen.getByRole("option", { name: "Grace 2" }))
  expect(onValueChange).toHaveBeenLastCalledWith("p2")
  expect((input as HTMLInputElement).value).toBe("Grace 2")
})

test("asks for the next page when the list reaches its end", async () => {
  const user = userEvent.setup({ delay: null })
  const source = peopleSource()
  const fetchPage = vi.spyOn(source, "fetchPage")
  render(<Single source={source} />)
  await user.click(screen.getByRole("button", { name: "Show options" }))
  await waitFor(() => expect(optionNames()).toHaveLength(10))
  const input = screen.getByRole("combobox", { name: "Owner" })
  input.focus()
  for (let step = 0; step < 10; step++) await user.keyboard("{ArrowDown}")
  await waitFor(() => expect(optionNames()).toHaveLength(20))
  expect(fetchPage.mock.lastCall?.[0].position).toEqual({ page: 2 })
})

test("follows cursors for a cursor source", async () => {
  const user = userEvent.setup({ delay: null })
  const source = peopleSource({ position: "cursor", total: "none" })
  const fetchPage = vi.spyOn(source, "fetchPage")
  render(<Single source={source} />)
  await user.click(screen.getByRole("button", { name: "Show options" }))
  await waitFor(() => expect(optionNames()).toHaveLength(10))
  screen.getByRole("combobox", { name: "Owner" }).focus()
  for (let step = 0; step < 10; step++) await user.keyboard("{ArrowDown}")
  await waitFor(() => expect(optionNames()).toHaveLength(20))
  expect(fetchPage.mock.lastCall?.[0].position).toEqual({ cursor: "10", direction: "forward" })
})

test("multiple shows chips named for removal, with labels for values that haven't loaded", async () => {
  const user = userEvent.setup({ delay: null })
  const onValueChange = vi.fn()
  render(
    <Field>
      <FieldLabel>Reviewers</FieldLabel>
      <ServerCombobox
        multiple
        source={peopleSource()}
        getLabel={(person) => person.name}
        defaultValue={["p44"]}
        valueLabels={{ p44: "Edsger 44" }}
        onValueChange={onValueChange}
        pageSize={10}
        debounce={0}
      />
    </Field>,
  )
  expect(screen.getByText("Edsger 44")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Show options" }))
  await waitFor(() => expect(optionNames()).toHaveLength(10))
  await user.click(screen.getByRole("option", { name: "Alan 3" }))
  expect(onValueChange).toHaveBeenLastCalledWith(["p44", "p3"], { labels: { p44: "Edsger 44", p3: "Alan 3" } })
  await user.click(screen.getByRole("button", { name: "Remove Edsger 44" }))
  expect(onValueChange).toHaveBeenLastCalledWith(["p3"], { labels: { p3: "Alan 3" } })
})

test("agents choose an option by its label; no axe violations", async () => {
  const onValueChange = vi.fn()
  const { container } = render(<Single source={peopleSource()} onValueChange={onValueChange} />)
  await waitFor(() => expect(agent.snapshot().some((entry) => entry.label === "Owner")).toBe(true))
  const result = await agent.act({ steps: [{ ref: "Owner", action: "setValue", args: ["Barbara 5"] }] })
  expect(result.ok, result.error?.message).toBe(true)
  expect(onValueChange).toHaveBeenLastCalledWith("p5")
  expect(await axeViolations(container)).toEqual([])
})

const nothingKnown: Readonly<Record<string, string>> = {}

/** The value's label comes from a read of its own, which `resolve` ends. */
function lateLabels() {
  const reads = new Map<string, () => void>()
  function Owner({ initial = null }: { initial?: string | null }) {
    const [value, setValue] = useState<string | null>(initial)
    const [labels, setLabels] = useState(nothingKnown)
    if (value !== null)
      reads.set(value, () => setLabels((known) => ({ ...known, [value]: people.find(({ id }) => id === value)!.name })))
    return (
      <Field>
        <FieldLabel>Owner</FieldLabel>
        <ServerCombobox
          source={source}
          getLabel={(person) => person.name}
          value={value}
          valueLabels={labels}
          valuesLoading={value !== null && labels[value] === undefined}
          onValueChange={setValue}
          pageSize={10}
          debounce={0}
        />
        <button type="button" onClick={() => setValue("p44")}>
          Assign Edsger
        </button>
      </Field>
    )
  }
  const source = peopleSource()
  const fetchPage = vi.spyOn(source, "fetchPage")
  const resolve = (value: string) => act(() => reads.get(value)?.())
  return { Owner, fetchPage, resolve }
}

const ownerInput = () => screen.getByRole<HTMLInputElement>("combobox", { name: "Owner" })

test("choosing keeps the focus and the label while the value's own label is read", async () => {
  const user = userEvent.setup({ delay: null })
  const { Owner, resolve } = lateLabels()
  render(<Owner />)
  const input = ownerInput()
  await user.type(input, "Grace 2")
  await user.keyboard("{ArrowDown}")
  await waitFor(() => expect(optionNames()).toEqual(["Grace 2", "Grace 22", "Grace 27"]))
  await user.click(screen.getByRole("option", { name: "Grace 2" }))
  const expectChosen = () => {
    expect(document.activeElement).toBe(input)
    expect(input.isConnected).toBe(true)
    expect(input.disabled).toBe(false)
    expect(input.value).toBe("Grace 2")
  }
  expectChosen()
  resolve("p2")
  expectChosen()
})

test("a value set elsewhere, whose label arrives later, keeps the field, its focus and what's being typed", async () => {
  const user = userEvent.setup({ delay: null })
  const { Owner, resolve } = lateLabels()
  render(<Owner />)
  const input = ownerInput()
  await user.click(screen.getByRole("button", { name: "Assign Edsger" }))
  await user.click(input)
  await user.type(input, "Al")
  expect(document.activeElement).toBe(input)
  resolve("p44")
  expect(document.activeElement).toBe(input)
  expect(input.value).toBe("Al")
  await user.tab()
  await waitFor(() => expect(input.value).toBe("Edsger 44"))
})

test("a form that opens with a value shows its label once it's read, without searching for it", async () => {
  const { Owner, fetchPage, resolve } = lateLabels()
  render(<Owner initial="p44" />)
  const input = ownerInput()
  expect(input.value).toBe("")
  expect(input.placeholder).toBe("Loading…")
  expect(input.getAttribute("aria-busy")).toBe("true")
  await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(1))
  resolve("p44")
  expect(ownerInput().value).toBe("Edsger 44")
  expect(ownerInput().getAttribute("aria-busy")).toBeNull()
  await new Promise((done) => setTimeout(done, 20))
  expect(fetchPage).toHaveBeenCalledTimes(1)
})

test("an uncontrolled value whose label arrives later shows it, and takes another choice", async () => {
  const user = userEvent.setup({ delay: null })
  const source = peopleSource()
  const onValueChange = vi.fn()
  const field = (labels: Readonly<Record<string, string>>) => (
    <ServerCombobox
      aria-label="Owner"
      source={source}
      getLabel={(person) => person.name}
      defaultValue="p44"
      valueLabels={labels}
      valuesLoading={labels === nothingKnown}
      onValueChange={onValueChange}
      pageSize={10}
      debounce={0}
    />
  )
  const { rerender } = render(field(nothingKnown))
  expect(ownerInput().value).toBe("")
  rerender(field({ p44: "Edsger 44" }))
  expect(ownerInput().value).toBe("Edsger 44")
  await user.click(screen.getByRole("button", { name: "Show options" }))
  await user.click(await screen.findByRole("option", { name: "Alan 3" }))
  expect(onValueChange).toHaveBeenLastCalledWith("p3", { labels: { p3: "Alan 3" } })
  expect(ownerInput().value).toBe("Alan 3")
})

test("opened again after a choice, however long ago, the list offers every option", async () => {
  const user = userEvent.setup({ delay: null })
  const source = peopleSource()
  const searches: (string | undefined)[] = []
  const fetchPage = vi.fn<typeof source.fetchPage>((query, context) => {
    searches.push(query.filter.q)
    return source.fetchPage(query, context)
  })
  render(<Single source={{ ...source, fetchPage }} />)
  await user.click(ownerInput())
  const everyone = await waitFor(() => {
    expect(optionNames()).toHaveLength(10)
    return optionNames()
  })
  await user.click(screen.getByRole("option", { name: "Grace 2" }))
  await act(() => new Promise((done) => setTimeout(done, 80)))
  expect(ownerInput().value).toBe("Grace 2")
  expect(searches).toEqual([undefined])
  await user.click(ownerInput())
  expect(optionNames()).toEqual(everyone)
})

test("a choice made by searching, or a search left without one, leaves every option for the next time", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Single source={peopleSource()} />)
  await user.type(ownerInput(), "Grace 27")
  await waitFor(() => expect(optionNames()).toEqual(["Grace 27"]))
  await user.click(screen.getByRole("option", { name: "Grace 27" }))
  expect(ownerInput().value).toBe("Grace 27")
  await user.click(ownerInput())
  await waitFor(() => expect(optionNames()).toHaveLength(10))
  await user.clear(ownerInput())
  await user.type(ownerInput(), "Alan 3")
  await waitFor(() => expect(optionNames()).not.toContain("Ada 1"))
  await user.tab()
  await user.click(ownerInput())
  await waitFor(() => expect(optionNames()).toContain("Ada 1"))
})

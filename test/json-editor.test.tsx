import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { mount } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { expect, test, vi } from "vitest"

import { JsonViewer, type JsonViewerValueDetails } from "@/components/ui/json-viewer"
import { jsonViewer } from "@/components/ui/json-viewer-primitive"
import { JsonOperation } from "@/components/ui/json-viewer-edit"

// Perf: CodeMirror loads with the file, before any test's timer starts; the text mode's lazy import then resolves from the module cache.
await import("@/components/ui/json-viewer-text")

const order = {
  id: 1042,
  paid: true,
  note: null,
  customer: { name: "Rosa", city: "Lugo" },
  lines: ["tea", "cup", "pot"],
}

const row = (name: RegExp) => screen.getByRole("treeitem", { name })
const setup = () => userEvent.setup({ delay: null })

function Editor(props: Partial<Parameters<typeof JsonViewer>[0]>) {
  return (
    <JsonViewer
      aria-label="Order"
      readOnly={false}
      defaultValue={order}
      defaultExpanded={["$.customer", "$.lines"]}
      {...props}
    />
  )
}

test("Enter edits a string in place; keys typed in the field stay out of the tree", async () => {
  const onValueChange = vi.fn<(value: unknown, details: JsonViewerValueDetails) => void>()
  render(<Editor onValueChange={onValueChange} />)
  const user = setup()
  await user.click(row(/^name/))
  await user.keyboard("{Enter}")
  const field = screen.getByRole("textbox", {
    name: "Value of $.customer.name",
  })
  expect(document.activeElement).toBe(field)
  await user.keyboard("{Control>}a{/Control}{ArrowDown}{ArrowUp}Lucía{Home}c")
  expect(document.activeElement).toBe(field)
  await user.keyboard("{Enter}")
  expect(onValueChange).toHaveBeenCalledTimes(1)
  const [value, details] = onValueChange.mock.lastCall ?? []
  expect(value).toMatchObject({ customer: { name: "cLucía" } })
  expect(details).toMatchObject({
    path: "$.customer.name",
    operation: "set",
    reason: "input-commit",
  })
  expect(document.activeElement).toBe(row(/^name/))
  expect(within(row(/^name/)).getByText('"cLucía"')).toBeTruthy()
})

test("Escape puts the value back and returns to the row", async () => {
  const onValueChange = vi.fn()
  render(<Editor onValueChange={onValueChange} />)
  const user = setup()
  await user.dblClick(within(row(/^city/)).getByText('"Lugo"'))
  await user.keyboard("{Control>}a{/Control}Vigo{Escape}")
  expect(onValueChange).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(row(/^city/))
  expect(within(row(/^city/)).getByText('"Lugo"')).toBeTruthy()
})

test("a number field refuses what isn't a number, with an overridable message", async () => {
  render(<Editor labels={{ invalidNumber: "Escribe un número" }} />)
  const user = setup()
  await user.click(row(/^id/))
  await user.keyboard("{Enter}{Control>}a{/Control}12a{Enter}")
  const field = screen.getByRole("textbox", { name: "Value of $.id" })
  expect(field.getAttribute("aria-invalid")).toBe("true")
  expect(screen.getByRole("alert").textContent).toBe("Escribe un número")
  await user.keyboard("{Backspace}{Enter}")
  expect(within(row(/^id/)).getByText("12")).toBeTruthy()
})

test("a boolean edits with a switch and null takes any JSON literal", async () => {
  render(<Editor />)
  const user = setup()
  await user.click(row(/^paid/))
  await user.keyboard("{Enter}")
  const toggle = screen.getByRole("switch", { name: "Value of $.paid" })
  expect(document.activeElement).toBe(toggle)
  await user.keyboard(" {Enter}")
  expect(within(row(/^paid/)).getByText("false")).toBeTruthy()
  await user.click(row(/^note/))
  await user.keyboard("{Enter}{Control>}a{/Control}42{Enter}")
  expect(row(/^note/).getAttribute("data-kind")).toBe("number")
})

test("F2 renames a key in its place and refuses one the object has", async () => {
  render(<Editor labels={{ duplicateKey: (key) => `«${key}» ya existe` }} />)
  const user = setup()
  await user.click(row(/^city/))
  await user.keyboard("{F2}{Control>}a{/Control}name{Enter}")
  expect(screen.getByRole("alert").textContent).toBe("«name» ya existe")
  await user.keyboard("{Control>}a{/Control}town{Enter}")
  expect(row(/^town/)).toBeTruthy()
  expect(document.activeElement).toBe(row(/^town/))
  const keys = within(screen.getByRole("treeitem", { name: /^customer/ }).parentElement ?? document.body)
  expect(keys.getAllByRole("treeitem").map((item) => item.getAttribute("data-json-path"))).toContain("$.customer.town")
})

test("Insert adds an entry beside the row: a key to name in an object, an item to fill in an array", async () => {
  const onValueChange = vi.fn<(value: unknown, details: JsonViewerValueDetails) => void>()
  render(<Editor onValueChange={onValueChange} />)
  const user = setup()
  await user.click(row(/^name/))
  await user.keyboard("{Insert}")
  expect(onValueChange.mock.lastCall?.[1]).toMatchObject({
    operation: "insert",
    path: "$.customer.key",
  })
  await user.keyboard("{Control>}a{/Control}zip{Enter}")
  expect(row(/^zip/)).toBeTruthy()
  await user.click(row(/^0.*tea/))
  await user.keyboard("{Insert}")
  const field = screen.getByRole("textbox", { name: "Value of $.lines[1]" })
  expect(document.activeElement).toBe(field)
  await user.keyboard("mug{Enter}")
  expect(row(/^1.*mug/)).toBeTruthy()
  expect(row(/^2.*cup/)).toBeTruthy()
})

test("Delete removes the row and selects the one now in its place; Alt+arrows move an item", async () => {
  render(<Editor />)
  const user = setup()
  await user.click(row(/^0.*tea/))
  await user.keyboard("{Alt>}{ArrowDown}{/Alt}")
  expect(row(/^1.*tea/).getAttribute("aria-selected")).toBe("true")
  expect(document.activeElement).toBe(row(/^1.*tea/))
  await user.keyboard("{Delete}")
  expect(screen.queryByRole("treeitem", { name: /tea/ })).toBeNull()
  expect(row(/^1.*pot/).getAttribute("aria-selected")).toBe("true")
  expect(document.activeElement).toBe(row(/^1.*pot/))
})

test("undo and redo step one change at a time, from the keys and the buttons", async () => {
  render(<Editor />)
  const user = setup()
  const undo = screen.getByRole("button", { name: "Undo" })
  expect(undo.getAttribute("aria-disabled") ?? undo.hasAttribute("disabled")).toBeTruthy()
  await user.click(row(/^city/))
  await user.keyboard("{Delete}")
  await user.click(row(/^id/))
  await user.keyboard("{Enter}{Control>}a{/Control}1{Enter}")
  expect(screen.queryByRole("treeitem", { name: /^city/ })).toBeNull()
  await user.keyboard("{Control>}z{/Control}")
  expect(within(row(/^id/)).getByText("1042")).toBeTruthy()
  expect(screen.queryByRole("treeitem", { name: /^city/ })).toBeNull()
  await user.click(screen.getByRole("button", { name: "Undo" }))
  expect(row(/^city/)).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Redo" }))
  expect(screen.queryByRole("treeitem", { name: /^city/ })).toBeNull()
  await user.click(row(/^id/))
  await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}")
  expect(within(row(/^id/)).getByText("1")).toBeTruthy()
})

test("Change type converts the selected value", async () => {
  render(<Editor />)
  const user = setup()
  await user.click(row(/^id/))
  await user.click(screen.getByRole("button", { name: "Change type" }))
  await user.click(await screen.findByRole("menuitemradio", { name: "String" }))
  expect(within(row(/^id/)).getByText('"1042"')).toBeTruthy()
})

function Controlled() {
  const [value, setValue] = useState<unknown>(order)
  return (
    <JsonViewer
      aria-label="Order"
      readOnly={false}
      value={value}
      onValueChange={(next, details) => {
        if (details.operation === JsonOperation.remove) details.cancel()
        else setValue(next)
      }}
    />
  )
}

test("a controlled value changes only when the app passes it back, and a cancel keeps it", async () => {
  render(<Controlled />)
  const user = setup()
  await user.click(row(/^id/))
  await user.keyboard("{Delete}")
  expect(row(/^id/)).toBeTruthy()
  await user.keyboard("{Enter}{Control>}a{/Control}7{Enter}")
  expect(within(row(/^id/)).getByText("7")).toBeTruthy()
})

test("read-only by default: Enter edits nothing and no edit bar shows", async () => {
  render(<JsonViewer aria-label="Order" value={order} />)
  const user = setup()
  await user.click(row(/^id/))
  await user.keyboard("{Enter}{Delete}")
  expect(screen.queryByRole("textbox")).toBeNull()
  expect(row(/^id/)).toBeTruthy()
  expect(screen.queryByRole("group", { name: "Edit JSON" })).toBeNull()
  expect(screen.queryByRole("radiogroup", { name: "View" })).toBeNull()
})

test("the text mode refuses to go back to the tree while the text isn't JSON", () => {
  const onValueChange = vi.fn()
  const viewer = mount(
    jsonViewer,
    { defaultValue: { a: 1 }, readOnly: false, onValueChange },
    `<root aria-label="Doc"></root>`,
  )
  try {
    expect(viewer.api.setMode("text")).toBe(true)
    expect(viewer.api.index().nodes.size).toBeGreaterThan(0)
    expect(viewer.state.text).toBe('{\n  "a": 1\n}')
    viewer.api.setText('{\n  "a": 2\n}')
    viewer.api.setText('{\n  "a": 23\n}')
    expect(onValueChange).toHaveBeenLastCalledWith({ a: 23 }, expect.objectContaining({ operation: "replace" }))
    viewer.api.setText('{\n  "a": 23,\n}')
    expect(viewer.state.textError).toMatchObject({ line: 3, column: 1 })
    expect(() => viewer.api.setMode("tree")).toThrow("can't show the tree: the text isn't JSON (line 3, column 1)")
    expect(() => viewer.api.set("$.a", 3)).toThrow("isn't available while the text isn't JSON")
    viewer.api.setText('{"a":23,"b":[]}')
    expect(viewer.api.setMode("tree")).toBe(true)
    expect(viewer.api.undo()).toBe(true)
    expect(viewer.state.value).toEqual({ a: 1 })
  } finally {
    viewer.unmount()
  }
})

test("the text mode loads CodeMirror and shows where the JSON breaks", async () => {
  render(<Editor />)
  const user = setup()
  await user.click(screen.getByRole("radio", { name: "Text" }))
  await act(() => import("@/components/ui/json-viewer-text"))
  await waitFor(() => {
    expect(document.querySelector(".cm-content")).toBeTruthy()
  })
  expect(document.querySelector(".cm-content")?.textContent).toContain('"customer": {')
  expect(screen.queryByRole("treeitem")).toBeNull()
})

test("editing one value of a large document keeps the other rows' nodes", async () => {
  const big = Array.from({ length: 2500 }, (_, at) => ({ at }))
  const onValueChange = vi.fn()
  render(
    <JsonViewer
      aria-label="Big"
      readOnly={false}
      defaultValue={big}
      defaultExpanded={["$[0]"]}
      onValueChange={onValueChange}
    />,
  )
  const user = setup()
  await user.click(row(/^at/))
  await user.keyboard("{Enter}{Control>}a{/Control}9{Enter}")
  expect(onValueChange.mock.lastCall?.[0][0]).toEqual({ at: 9 })
  expect(onValueChange.mock.lastCall?.[0][1]).toBe(big[1])
  expect(screen.getAllByRole("treeitem").length).toBeLessThan(200)
})

const agent = createAgent({ allow: (step) => !step.confirm })
const step = (action: string, ...args: unknown[]) => act(() => agent.act({ steps: [{ ref: "Order", action, args }] }))

test("an agent edits by path and hears why an edit can't apply", async () => {
  render(<Editor />)
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  const viewer = agent.snapshot().find((entry) => entry.component === "json-viewer")
  expect(viewer?.actions).toEqual(
    expect.arrayContaining(["set", "insert", "rename", "convert", "move", "undo", "redo", "setMode"]),
  )
  expect((await step("set", "customer.name", "Lucía")).ok).toBe(true)
  expect(within(row(/^name/)).getByText('"Lucía"')).toBeTruthy()
  expect((await step("insert", "lines", 0, "jar")).ok).toBe(true)
  expect(row(/^0.*jar/)).toBeTruthy()
  expect((await step("rename", "$.customer.city", "town")).ok).toBe(true)
  expect((await step("convert", "$.id", "string")).ok).toBe(true)
  expect((await step("move", "$.lines[0]", 3)).ok).toBe(true)
  expect(row(/^3.*jar/)).toBeTruthy()
  expect((await step("undo")).ok).toBe(true)
  expect(row(/^0.*jar/)).toBeTruthy()
  expect((await step("redo")).ok).toBe(true)

  expect((await step("set", "$.nope", 1)).error?.message).toContain('found no path "$.nope"')
  expect((await step("insert", "$.customer", "name", 1)).error?.message).toContain(
    'insert can\'t use "name": the object already has it',
  )
  expect((await step("rename", "$.customer.name", "town")).error?.message).toContain("already has it")
  expect((await step("insert", "$.id", "x", 1)).error?.message).toContain("holds no entries")
  expect((await step("move", "$.lines[0]", 9)).error?.message).toContain("can't use index 9")
  expect((await step("convert", "$.id", "date")).error?.message).toContain("takes one of")
  expect((await step("redo")).error?.message).toContain("has nothing to redo")
})

test("removing is asked of a person first", async () => {
  render(<Editor />)
  const ask = vi.fn(() => false)
  const asking = createAgent({
    allow: (entry) => (entry.confirm ? ask() : true),
  })
  const refused = await act(() => asking.act({ steps: [{ ref: "Order", action: "remove", args: ["$.id"] }] }))
  expect(refused.ok).toBe(false)
  expect(ask).toHaveBeenCalled()
  expect(row(/^id/)).toBeTruthy()
  const approving = createAgent({ allow: () => true })
  const removed = await act(() =>
    approving.act({
      steps: [{ ref: "Order", action: "remove", args: ["$.id"] }],
    }),
  )
  expect(removed.ok, removed.error?.message).toBe(true)
  expect(screen.queryByRole("treeitem", { name: /^id/ })).toBeNull()
})

test("a read-only viewer refuses every edit with why", async () => {
  render(<JsonViewer aria-label="Order" value={order} />)
  expect((await step("set", "$.id", 1)).error?.message).toContain("set isn't available: the JSON is read-only")
  expect((await step("setMode", "text")).error?.message).toContain("the JSON is read-only")
})

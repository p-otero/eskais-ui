import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { checkServer, mount } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { JsonViewer } from "@/components/ui/json-viewer"
import { findJson, indexJson, resolvePath } from "@/components/ui/json-viewer-model"
import { jsonViewer } from "@/components/ui/json-viewer-primitive"
import { isComponent } from "./agent-snapshot"
import { SnapshotTail } from "@/lib/page-step-agent"

const agent = createAgent()
const writeText = vi.fn((_text: string) => Promise.resolve())

const order = {
  id: 1042,
  paid: true,
  note: null,
  customer: { name: "Rosa Díaz", "e-mail": "rosa@example.com" },
  lines: [
    { sku: "TEA-01", qty: 2 },
    { sku: "CUP-07", qty: 1 },
  ],
}

beforeEach(() => {
  writeText.mockClear()
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  })
})

afterEach(() => {
  Reflect.deleteProperty(navigator, "clipboard")
})

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
const row = (name: RegExp) => screen.getByRole("treeitem", { name })

test("the model names paths like JSONPath and finds keys and values, accents aside", () => {
  const index = indexJson(order)
  expect(index.order).toContain('$.customer["e-mail"]')
  expect(index.order).toContain("$.lines[1].sku")
  expect(resolvePath(index, "lines[0].qty")).toBe("$.lines[0].qty")
  expect(resolvePath(index, ".id")).toBe("$.id")
  expect(findJson(index, "diaz")).toEqual(["$.customer.name"])
  expect(findJson(index, "sku")).toEqual(["$.lines[0].sku", "$.lines[1].sku"])
  expect(indexJson("plain").items).toEqual([{ value: "$", label: "$" }])
})

test("the primitive renders on the server and refuses paths it doesn't have", () => {
  checkServer(jsonViewer, { defaultValue: order }, "<root>rows</root>")
  const viewer = mount(jsonViewer, { defaultValue: order, expandDepth: 0 }, `<root aria-label="Order"></root>`)
  try {
    expect(viewer.api.expand("customer")).toBe(true)
    expect(viewer.api.expandedPaths()).toEqual(["$.customer"])
    expect(() => viewer.api.expand("$.missing")).toThrow('`expand` found no path "$.missing" in the JSON.')
    expect(() => viewer.api.collapse("$.id")).toThrow('"$.id" is a number, which doesn\'t open.')
    expect(() => viewer.api.find("nothing here")).toThrow('found no key or value holding "nothing here"')
  } finally {
    viewer.unmount()
  }
})

test("rows show keys and coloured values, open and close with the keyboard", async () => {
  render(<JsonViewer aria-label="Order" value={order} defaultExpanded={[]} />)
  const id = row(/^id/)
  expect(within(id).getByText("1042").className).toContain("text-syntax-number")
  expect(within(row(/^note/)).getByText("null").className).toContain("text-syntax-keyword")
  expect(within(row(/^customer/)).getByText("{2}")).toBeTruthy()
  expect(screen.queryByRole("treeitem", { name: /^name/ })).toBeNull()

  const user = userEvent.setup({ delay: null })
  await user.click(id)
  await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowRight}")
  expect(row(/^name/)).toBeTruthy()
  expect(row(/^customer/).getAttribute("aria-expanded")).toBe("true")
})

test("search opens the way to each match and steps through them", async () => {
  render(<JsonViewer aria-label="Order" value={order} defaultExpanded={[]} />)
  const user = userEvent.setup({ delay: null })
  await user.type(screen.getByRole("searchbox", { name: "Find in JSON" }), "qty")
  expect(screen.getByText("1 / 2")).toBeTruthy()
  expect(row(/^qty/).getAttribute("aria-selected")).toBe("true")
  await user.keyboard("{Enter}")
  expect(screen.getByText("2 / 2")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Previous match" }))
  expect(screen.getByText("1 / 2")).toBeTruthy()
  await user.click(screen.getByRole("searchbox", { name: "Find in JSON" }))
  await user.keyboard("{Escape}")
  expect(screen.queryByText(/\/ 2/)).toBeNull()
})

test("Copy path and Copy value write the selected node", async () => {
  const onCopy = vi.fn()
  render(<JsonViewer aria-label="Order" value={order} defaultSelected="$.customer" onCopy={onCopy} />)
  const user = userEvent.setup({ delay: null })
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  })
  await user.click(screen.getByRole("button", { name: "Copy path" }))
  await settle()
  expect(writeText).toHaveBeenLastCalledWith("$.customer")
  expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Copy value" }))
  await settle()
  expect(JSON.parse(writeText.mock.lastCall?.[0] ?? "")).toEqual(order.customer)
  expect(onCopy).toHaveBeenCalledTimes(2)
})

test("a large array renders only the rows in view", () => {
  const big = Array.from({ length: 5000 }, (_, at) => ({ at }))
  render(<JsonViewer aria-label="Big" value={big} defaultExpanded={[]} />)
  expect(screen.getAllByRole("treeitem").length).toBeLessThan(200)
})

test("an agent expands, finds, selects and copies by path, and hears why when it can't", async () => {
  render(<JsonViewer aria-label="Order" value={order} defaultExpanded={[]} />)
  await settle()
  const entries = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== SnapshotTail.more)
  for (const entry of entries) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  const viewer = entries.find((entry) => entry.component === "json-viewer")
  expect(viewer?.actions).toEqual(expect.arrayContaining(["expand", "collapse", "select", "find", "copy"]))
  expect(entries.some(isComponent("tree"))).toBe(false)

  const step = (action: string, ...args: unknown[]) => act(() => agent.act({ steps: [{ ref: "Order", action, args }] }))

  const expanded = await step("expand", "lines[1]")
  expect(expanded.ok, expanded.error?.message).toBe(true)
  expect(row(/^sku.*CUP-07/)).toBeTruthy()
  expect((await step("find", "rosa@")).ok).toBe(true)
  expect(row(/^e-mail/).getAttribute("aria-selected")).toBe("true")
  expect((await step("copy", "$.lines[0]", "value")).ok).toBe(true)
  await settle()
  expect(JSON.parse(writeText.mock.lastCall?.[0] ?? "")).toEqual(order.lines[0])

  expect((await step("expand", "$.nope")).error?.message).toContain('found no path "$.nope"')
  expect((await step("find", "zzz")).error?.message).toContain('found no key or value holding "zzz"')
  expect((await step("copy", "$.id", "size")).error?.message).toContain('copies "path" or "value"')
})

test("an object or array that holds nothing says so", () => {
  const { rerender } = render(<JsonViewer aria-label="Order" value={{}} />)
  expect(screen.getByText("No entries")).toBeTruthy()
  rerender(<JsonViewer aria-label="Order" value={[]} labels={{ empty: "Sin datos" }} />)
  expect(screen.getByText("Sin datos")).toBeTruthy()
  rerender(<JsonViewer aria-label="Order" value={null} />)
  expect(screen.queryByText("No entries")).toBeNull()
})

import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { checkServer } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { renderToString } from "react-dom/server"
import { afterEach, expect, test } from "vitest"

import { NodeCanvas, type CanvasGraph, type NodeCanvasProps } from "@/components/ui/node-canvas"
import { nodeCanvas } from "@/components/ui/node-canvas-primitive"

const flow: CanvasGraph = {
  nodes: [
    { id: "fetch", label: "Fetch", position: { x: 0, y: 0 }, description: "Reads the orders" },
    { id: "transform", label: "Transform", position: { x: 320, y: 0 } },
    { id: "notify", label: "Notify", position: { x: 320, y: 192 } },
    { id: "archive", label: "Archive", position: { x: 640, y: 0 } },
  ],
  edges: [
    { id: "a", source: "fetch", target: "transform", label: "orders" },
    { id: "b", source: "transform", target: "archive" },
  ],
}

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

afterEach(() => {
  approve = false
})

function Flow(props: Partial<NodeCanvasProps>) {
  const [graph, setGraph] = useState(flow)
  return (
    <>
      <NodeCanvas label="Order flow" value={graph} onValueChange={setGraph} fitView={false} {...props} />
      <output data-testid="graph">{JSON.stringify(graph)}</output>
    </>
  )
}

const stored = (): CanvasGraph => JSON.parse(screen.getByTestId("graph").textContent || "{}")
const positionOf = (id: string) => stored().nodes.find((node) => node.id === id)?.position
const node = (name: string) => screen.getByRole("option", { name })
const selected = () =>
  screen
    .getAllByRole("option")
    .filter((option) => option.getAttribute("aria-selected") === "true")
    .map((option) => option.getAttribute("aria-label"))
const step = (action: string, ...args: unknown[]) =>
  act(() => agent.act({ steps: [{ ref: "Order flow", action, args }] }))
const message = async (action: string, ...args: unknown[]) => (await step(action, ...args)).error?.message ?? ""

test("the nodes are a list of options, each with what it connects to", () => {
  render(<Flow />)
  const list = screen.getByRole("listbox", { name: "Nodes" })
  expect(within(list).getAllByRole("option")).toHaveLength(4)
  expect(node("Transform").getAttribute("aria-description")).toBe("Connects to Archive. Comes from Fetch.")
  expect(node("Fetch").getAttribute("aria-roledescription")).toBe("node")
  expect(node("Fetch").getAttribute("tabindex")).toBe("0")
  expect(node("Notify").getAttribute("tabindex")).toBe("-1")
  expect(screen.getByRole("group", { name: "Order flow" }).getAttribute("aria-roledescription")).toBe("node canvas")
  expect(screen.getByText("orders")).toBeTruthy()
  expect(document.querySelectorAll("[data-slot=node-canvas-edge]")).toHaveLength(2)
})

test("a press selects a node, Shift adds one, and Escape clears", async () => {
  const user = userEvent.setup()
  render(<Flow />)
  await user.click(node("Fetch"))
  expect(selected()).toEqual(["Fetch"])
  await user.keyboard("{Shift>}")
  await user.click(node("Notify"))
  await user.keyboard("{/Shift}")
  expect(selected()).toEqual(["Fetch", "Notify"])
  await user.keyboard("{Escape}")
  expect(selected()).toEqual([])
})

test("arrows walk to the nearest node, ] and [ follow edges, Space selects", async () => {
  const user = userEvent.setup()
  render(<Flow />)
  act(() => {
    node("Fetch").focus()
  })
  await user.keyboard("{ArrowRight}")
  expect(document.activeElement).toBe(node("Transform"))
  await user.keyboard("{ArrowDown}")
  expect(document.activeElement).toBe(node("Notify"))
  await user.keyboard("{ArrowUp}[[")
  expect(document.activeElement).toBe(node("Fetch"))
  await user.keyboard("]]")
  expect(document.activeElement).toBe(node("Archive"))
  await user.keyboard(" ")
  expect(selected()).toEqual(["Archive"])
})

test("Alt and an arrow move a node on the grid, and Ctrl+Z puts it back", async () => {
  const user = userEvent.setup()
  render(<Flow grid={20} />)
  act(() => {
    node("Notify").focus()
  })
  await user.keyboard("{Alt>}{ArrowRight}{ArrowRight}{/Alt}")
  expect(positionOf("notify")).toEqual({ x: 360, y: 200 })
  await user.keyboard("{Control>}z{/Control}")
  expect(positionOf("notify")).toEqual({ x: 340, y: 200 })
  await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}")
  expect(positionOf("notify")).toEqual({ x: 360, y: 200 })
})

test("Delete removes the selection with its edges, and the bar's undo brings them back", async () => {
  const user = userEvent.setup()
  render(<Flow />)
  await user.click(node("Transform"))
  await user.keyboard("{Delete}")
  expect(stored().nodes.map(({ id }) => id)).toEqual(["fetch", "notify", "archive"])
  expect(stored().edges).toEqual([])
  await user.click(screen.getByRole("button", { name: "Undo" }))
  expect(stored().edges).toHaveLength(2)
  expect(screen.getByRole("button", { name: "Delete selection" }).getAttribute("data-agent-confirm")).toBeTruthy()
})

test("the tool switches what a drag on empty canvas does", async () => {
  const user = userEvent.setup()
  render(<Flow />)
  const root = screen.getByRole("group", { name: "Order flow" })
  expect(root.dataset.tool).toBe("pan")
  await user.click(screen.getByRole("button", { name: "Select: drag to select" }))
  expect(root.dataset.tool).toBe("select")
})

test("an agent adds, moves, connects, selects and undoes", async () => {
  render(<Flow />)
  const entry = agent.snapshot().find((each) => each.component === "node-canvas")
  expect(entry?.label).toBe("Order flow")
  expect(entry?.actions).toEqual(
    expect.arrayContaining(["addNode", "moveNode", "connect", "select", "selectAll", "undo", "redo", "fit"]),
  )
  for (const each of agent.snapshot()) expect(each.label, `${each.component} has no name`).toBeTruthy()

  const added = await step("addNode", "Report", 640, 192)
  expect(added.ok, added.error?.message).toBe(true)
  expect(stored().nodes.at(-1)).toMatchObject({ id: "report", label: "Report", position: { x: 640, y: 192 } })
  expect((await step("moveNode", "Notify", 320, 320)).ok).toBe(true)
  expect(positionOf("notify")).toEqual({ x: 320, y: 320 })
  expect((await step("connect", "Transform", "Notify")).ok).toBe(true)
  expect(stored().edges.at(-1)).toMatchObject({ source: "transform", target: "notify" })
  expect(node("Notify").getAttribute("aria-description")).toBe("Comes from Transform.")
  expect((await step("select", "Fetch, Notify")).ok).toBe(true)
  expect(selected()).toEqual(["Fetch", "Notify"])
  expect((await step("undo")).ok).toBe(true)
  expect(stored().edges).toHaveLength(2)
})

test("an agent hears why a step can't run, and the graph stays", async () => {
  render(
    <Flow
      canConnect={({ target }) => (target === "fetch" ? "Fetch only starts a flow" : true)}
      onValueChange={undefined}
    />,
  )
  const before = JSON.stringify(stored())
  expect(await message("connect", "Fetch", "Transform")).toContain(
    'connect isn\'t available: "Fetch" is already connected to "Transform"',
  )
  expect(await message("connect", "Notify", "Fetch")).toContain("Fetch only starts a flow")
  expect(await message("connect", "Notify", "Notify")).toContain("itself")
  expect(await message("connect", "Notify", "Archive", "missing")).toContain("missing")
  expect(await message("moveNode", "Ghost", 0, 0)).toContain("Nodes: Fetch (fetch), Transform (transform)")
  expect(await message("moveNode", "Notify", "left", 0)).toContain("as a number")
  expect(await message("undo")).toContain("nothing to undo")
  expect(await message("setTool", "lasso")).toContain('"pan" or "select"')
  expect(JSON.stringify(stored())).toBe(before)
})

test("an app that cancels a change, or a read-only canvas, refuses with the reason", async () => {
  const { unmount } = render(<NodeCanvas label="Order flow" defaultValue={flow} readOnly />)
  expect(await message("moveNode", "Notify", 0, 0)).toContain("read-only")
  expect(await message("undo")).toContain("read-only")
  expect(agent.snapshot().some((each) => each.actions.includes("removeNodes"))).toBe(false)
  unmount()
  render(
    <NodeCanvas
      label="Order flow"
      defaultValue={flow}
      onValueChange={(_graph, details) => {
        details.cancel()
      }}
    />,
  )
  expect(await message("moveNode", "Notify", 0, 0)).toContain("moveNode was refused by the app")
  expect(node("Notify").style.top).toBe("192px")
})

const removeArchive = () =>
  act(() => agent.act({ steps: [{ ref: "Order flow", action: "removeNodes", args: ["Archive"] }] }))

test("removing waits for the person's say-so, and undo brings it back", async () => {
  render(<Flow />)
  expect((await removeArchive()).ok).toBe(false)
  expect(stored().nodes).toHaveLength(4)
  approve = true
  const removed = await removeArchive()
  expect(removed.ok, removed.error?.message).toBe(true)
  expect(stored().nodes.map(({ id }) => id)).not.toContain("archive")
  expect(stored().edges).toHaveLength(1)
  const unplug = await act(() =>
    agent.act({ steps: [{ ref: "Order flow", action: "disconnect", args: ["Fetch -> Transform"] }] }),
  )
  expect(unplug.ok, unplug.error?.message).toBe(true)
  expect(stored().edges).toEqual([])
  expect((await step("undo")).ok).toBe(true)
  expect(stored().edges).toHaveLength(1)
})

test("the server renders every node in view in its place", () => {
  const html = renderToString(<NodeCanvas label="Order flow" defaultValue={flow} />)
  expect(html).toContain("Transform")
  expect(html).toContain("left:320px")
  checkServer(nodeCanvas, { defaultValue: flow }, `<root aria-label="Order flow"><world></world></root>`)
})

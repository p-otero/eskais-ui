import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { checkServer } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { renderToString } from "react-dom/server"
import { expect, test } from "vitest"

import { ZoomPan } from "@/components/ui/zoom-pan"
import { layerStyle, zoomPan } from "@/components/ui/zoom-pan-primitive"

const agent = createAgent()

function Plan(props: Partial<Parameters<typeof ZoomPan>[0]>) {
  return (
    <ZoomPan label="Floor plan" maxZoom={2} {...props}>
      <div style={{ width: 800, height: 600 }}>Kitchen</div>
    </ZoomPan>
  )
}

const layer = () => document.querySelector<HTMLElement>("[data-slot=zoom-pan-content]")
const step = (action: string, ...args: unknown[]) =>
  act(() => agent.act({ steps: [{ ref: "Floor plan", action, args }] }))

test("the content moves as one layer, by its transform alone", () => {
  render(<Plan defaultViewport={{ x: 40, y: -20, zoom: 1.5 }} />)
  expect(layer()?.style.transform).toBe("translate(40px, -20px) scale(1.5)")
  expect(layerStyle({ x: 1, y: 2, zoom: 3 })).not.toContain("--")
  const view = screen.getByRole("group", { name: "Floor plan" })
  expect(view.getAttribute("aria-roledescription")).toBe("zoomable view")
  expect(view.getAttribute("aria-describedby")).toBeTruthy()
})

test("plus, minus and 0 zoom, the arrows pan, and the bar shows the zoom", async () => {
  const user = userEvent.setup()
  render(<Plan />)
  act(() => {
    screen.getByRole("group", { name: "Floor plan" }).focus()
  })
  await user.keyboard("+")
  expect(layer()?.style.transform).toMatch(/scale\(1\.2/)
  expect(screen.getByRole("button", { name: /^Zoom 1\d\d%/ })).toBeTruthy()
  await user.keyboard("0")
  expect(layer()?.style.transform).toMatch(/scale\(1\)/)
  await user.keyboard("{ArrowLeft}")
  expect(layer()?.style.transform).toMatch(/^translate\(0px(, 0px)?\) scale\(1\)$/)
  await user.keyboard("-")
  expect(layer()?.style.transform).toMatch(/scale\(0\.8/)
})

test("the bar's buttons zoom, and stop at the limits", async () => {
  const user = userEvent.setup()
  render(<Plan defaultViewport={{ x: 0, y: 0, zoom: 2 }} />)
  const zoomIn = screen.getByRole("button", { name: "Zoom in" })
  expect(zoomIn.getAttribute("aria-disabled") ?? zoomIn.getAttribute("disabled")).not.toBeNull()
  await user.click(screen.getByRole("button", { name: "Zoom out" }))
  expect(layer()?.style.transform).toMatch(/scale\(1\.6/)
  await user.click(screen.getByRole("button", { name: /^Zoom \d+%, reset/ }))
  expect(layer()?.style.transform).toMatch(/scale\(1\)/)
})

test("an agent zooms and pans, and hears why a step can't run", async () => {
  const changes: number[] = []
  render(<Plan onViewportChange={(viewport) => changes.push(viewport.zoom)} />)
  const entry = agent.snapshot().find((each) => each.component === "zoom-pan")
  expect(entry?.label).toBe("Floor plan")
  expect(entry?.actions).toEqual(expect.arrayContaining(["zoomTo", "zoomIn", "zoomOut", "panTo", "fit", "reset"]))

  expect((await step("zoomTo", 2)).ok).toBe(true)
  expect(layer()?.style.transform).toMatch(/scale\(2\)/)
  expect((await step("zoomIn")).error?.message).toContain("zoomIn isn't available at the largest zoom")
  expect((await step("zoomTo", 9)).error?.message).toContain("from 0.1 to 2")
  expect((await step("zoomTo", "big")).error?.message).toContain("as a number")
  expect((await step("panTo", 100, 50)).ok).toBe(true)
  expect(layer()?.style.transform).toBe("translate(-200px, -100px) scale(2)")
  expect(changes).toEqual([2, 2])
})

test("a controlled view moves only when the app says so", async () => {
  render(<Plan viewport={{ x: 0, y: 0, zoom: 1 }} />)
  expect((await step("zoomTo", 1.5)).ok).toBe(true)
  expect(layer()?.style.transform).toMatch(/scale\(1\)/)
})

test("the server renders the content in place", () => {
  const html = renderToString(<Plan defaultViewport={{ x: 10, y: 10, zoom: 1 }} />)
  expect(html).toContain("Kitchen")
  expect(html).toContain("transform:translate(10px,10px) scale(1)")
  checkServer(
    zoomPan,
    { defaultViewport: { x: 0, y: 0, zoom: 1 } },
    `<root aria-label="Plan"><content></content></root>`,
  )
})

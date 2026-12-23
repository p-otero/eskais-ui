import { act, render, screen } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { useId, useState } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, expect, test, vi } from "vitest"

import { Button } from "@/components/ui/button"
import { SkeletonOf } from "@/components/ui/skeleton-of"
import { assumeType } from "@/lib/narrow"

import { isOnPage } from "./agent-snapshot"
import { useEffectCall } from "./helpers/use-effect-call"
import { axeViolations, settle } from "./overlay-helpers"

type Order = { number: string; customer: string }

const sample: Order = { number: "0000", customer: "Customer name" }
const real: Order = { number: "4821", customer: "Lucía Herrera" }
const ran = vi.fn<(number: string) => void>()

// Workaround: jsdom lays nothing out and has no Range.getClientRects; the browser check measures the real outline.
Range.prototype.getClientRects = () => assumeType<DOMRectList>([])

afterEach(() => {
  ran.mockClear()
})

function OrderCard({ order }: { order: Order }) {
  const titleId = useId()
  const [note] = useState(`Note for ${order.customer}`)
  useEffectCall(ran, order.number)
  return (
    <section aria-labelledby={titleId}>
      <h3 id={titleId}>{order.customer}</h3>
      <p>{note}</p>
      <input name="quantity" aria-label="Quantity" defaultValue="1" />
      <Button>Refund</Button>
    </section>
  )
}

function Loader({ order }: { order?: Order }) {
  return (
    <SkeletonOf loading={!order} label="Loading order">
      <OrderCard order={order ?? sample} />
    </SkeletonOf>
  )
}

function Form({ order }: { order?: Order }) {
  return (
    <form aria-label="Order">
      <Loader order={order} />
    </form>
  )
}

const outlineOf = (container: Element) => container.querySelector("[data-slot=skeleton-of-outline]")!
const sampleOf = (container: Element) => container.querySelector<HTMLElement>("[data-slot=skeleton-of-sample]")!

test("draws the outline from the component rendered hidden with the sample, and never runs its effects", async () => {
  const { container } = render(<Loader />)
  await settle()
  expect(sampleOf(container).style.display).toBe("none")
  expect(outlineOf(container).textContent).toContain("Customer name")
  expect(ran).not.toHaveBeenCalled()
  expect(container.querySelector("[data-slot=skeleton-of]")?.getAttribute("aria-busy")).toBe("true")
})

test("nothing of the sample can be reached, focused or read", async () => {
  const { container } = render(<Loader />)
  await settle()
  const outline = outlineOf(container)
  expect(outline.hasAttribute("inert")).toBe(true)
  expect(outline.getAttribute("aria-hidden")).toBe("true")
  expect(outline.hasAttribute("data-agent-hidden")).toBe(true)
  expect(screen.queryByRole("button")).toBeNull()
  expect(screen.queryByRole("heading")).toBeNull()
  expect(screen.getAllByRole("status").map((status) => status.textContent)).toEqual(["Loading order"])
  expect(await axeViolations(container)).toEqual([])
})

test("the copy keeps no ids, references or form names to collide with the page", async () => {
  const { container } = render(<Loader />)
  await settle()
  expect(outlineOf(container).querySelector("[id], [aria-labelledby], [name]")).toBeNull()
})

test("a form around it never submits the sample's fields while it loads, and submits the real ones after", async () => {
  const { rerender } = render(<Form />)
  await settle()
  const form = screen.getByRole("form", { name: "Order" })
  expect([...new FormData(assumeType<HTMLFormElement>(form)).entries()]).toEqual([])
  rerender(<Form order={real} />)
  await settle()
  expect([...new FormData(assumeType<HTMLFormElement>(form)).entries()]).toEqual([["quantity", "1"]])
})

test("a new mount of the same component draws the last sample's outline at once, never a real record's", async () => {
  const first = render(<Loader />)
  await settle()
  first.rerender(<Loader order={real} />)
  await settle()
  first.unmount()
  const { container } = render(
    <SkeletonOf loading>
      <OrderCard order={{ number: "0001", customer: "Another sample" }} />
    </SkeletonOf>,
  )
  const text = outlineOf(container).textContent
  expect(text).toContain("Customer name")
  expect(text).not.toContain("Lucía Herrera")
  await settle()
  expect(outlineOf(container).textContent).toContain("Another sample")
})

test("a host element's children share no outline with other screens", async () => {
  const first = render(
    <SkeletonOf loading>
      <p>Other screen</p>
    </SkeletonOf>,
  )
  await settle()
  first.unmount()
  const { container } = render(
    <SkeletonOf loading>
      <p>This screen</p>
    </SkeletonOf>,
  )
  expect(outlineOf(container).textContent).toBe("")
  await settle()
  expect(outlineOf(container).textContent).toBe("This screen")
})

test("the real record mounts fresh when it arrives: its effects run once and no state stays from the sample", async () => {
  const { container, rerender } = render(<Loader />)
  await settle()
  rerender(<Loader order={real} />)
  await settle()
  expect(ran.mock.calls).toEqual([["4821"]])
  expect(screen.getByRole("heading", { name: "Lucía Herrera" })).toBeTruthy()
  expect(screen.getByText("Note for Lucía Herrera")).toBeTruthy()
  expect(container.querySelector("[data-slot=skeleton-of-outline], [data-slot=skeleton-of-bones]")).toBeNull()
  expect(container.querySelector("[data-slot=skeleton-of]")?.hasAttribute("aria-busy")).toBe(false)
})

test("a second load shows the last outline at once, before React renders the sample again", async () => {
  const { container, rerender } = render(<Loader />)
  await settle()
  rerender(<Loader order={real} />)
  await settle()
  rerender(<Loader />)
  expect(outlineOf(container).textContent).toContain("Customer name")
})

test("an agent sees nothing of the sample while it loads, and the component once it arrives", async () => {
  const agent = createAgent()
  const { rerender } = render(<Loader />)
  await settle()
  expect(agent.snapshot().filter(isOnPage)).toEqual([])
  rerender(<Loader order={real} />)
  await settle()
  expect(
    agent
      .snapshot()
      .filter(isOnPage)
      .map((entry) => entry.label),
  ).toContain("Refund")
})

test("hydration keeps the outline the server rendered from the sample, without running an effect", async () => {
  const container = document.createElement("div")
  container.innerHTML = renderToString(<Loader />)
  // Spec: the server renders the sample inside the outline (test/skeleton-of-server.test.tsx); here it stands in.
  outlineOf(container).innerHTML = renderToString(<OrderCard order={sample} />)
  outlineOf(container).setAttribute("disabled", "")
  const form = document.createElement("form")
  form.append(container)
  document.body.append(form)
  expect([...new FormData(form).entries()]).toEqual([])
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined)
  const root = await act(async () => hydrateRoot(container, <Loader />))
  expect(errors).not.toHaveBeenCalled()
  expect(outlineOf(container).textContent).toContain("Customer name")
  await settle()
  expect(ran).not.toHaveBeenCalled()
  act(() => {
    root.unmount()
  })
  form.remove()
  errors.mockRestore()
})

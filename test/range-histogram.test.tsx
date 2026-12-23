import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { checkServer, mount } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { expect, test, vi } from "vitest"

import { RangeHistogram } from "@/components/ui/range-histogram"
import { rangeHistogram } from "@/components/ui/range-histogram-primitive"
import { rangeScale } from "@/components/ui/range-histogram-scale"
import type { HistogramBucket, NumberRange } from "@/lib/histogram-buckets"
import { isOnPage } from "./agent-snapshot"

const agent = createAgent()

const buckets: HistogramBucket[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((index) => ({
  from: index * 100,
  to: (index + 1) * 100,
  count: [4, 8, 12, 20, 16, 10, 6, 3, 1, 0][index] ?? 0,
}))

function Price({ onValueChange }: { onValueChange?: (value: NumberRange | null) => void }) {
  const [value, setValue] = useState<NumberRange | null>(null)
  return (
    <RangeHistogram
      label="Price"
      locale="en-US"
      buckets={buckets}
      value={value}
      onValueChange={(next) => {
        setValue(next)
        onValueChange?.(next)
      }}
    />
  )
}

const thumbs = () => screen.getAllByRole("slider")
const status = () => screen.getByRole("status")

test("primitive: setRange orders the ends, a whole domain reads as no range, and clear holds every value", () => {
  const onValueChange = vi.fn()
  const view = mount(
    rangeHistogram,
    { domain: { min: 0, max: 100 }, onValueChange },
    `<root aria-label="Price"></root>`,
  )
  try {
    expect(view.api.setRange(60, 20)).toBe(true)
    expect(view.state.value).toEqual({ min: 20, max: 60 })
    expect(view.api.setRange("0", 100)).toBe(true)
    expect(view.state.value).toBeNull()
    expect(view.api.clear()).toBe(true)
    expect(onValueChange).toHaveBeenCalledTimes(2)
  } finally {
    view.unmount()
  }
})

test("primitive: renders on the server", () => {
  checkServer(rangeHistogram, { domain: { min: 0, max: 1 } }, `<root aria-label="Price"></root>`)
})

test("two thumbs named by their end, read as values, over the whole domain", () => {
  render(<Price />)
  expect(screen.getByRole("group", { name: "Price" })).toBeTruthy()
  const [low, high] = thumbs()
  expect(low?.getAttribute("aria-label")).toBe("Minimum")
  expect(high?.getAttribute("aria-label")).toBe("Maximum")
  expect(low?.getAttribute("aria-valuetext")).toBe("0")
  expect(high?.getAttribute("aria-valuetext")).toBe("1,000")
  expect(screen.getByText("80 results", { selector: "span" })).toBeTruthy()
})

test("a key moves a thumb and commits once it comes up, with the range and its count", async () => {
  const onValueChange = vi.fn()
  render(<Price onValueChange={onValueChange} />)
  const low = thumbs()[0]!
  act(() => {
    low.focus()
  })
  const user = userEvent.setup()
  await user.keyboard("{PageUp>}")
  expect(onValueChange).not.toHaveBeenCalled()
  await user.keyboard("{/PageUp}")
  expect(onValueChange).toHaveBeenCalledTimes(1)
  expect(onValueChange).toHaveBeenLastCalledWith({ min: 100, max: 1000 })
  expect(status().textContent).toBe("100 – 1,000, 76 results")
  await userEvent.keyboard("{Home}")
  expect(onValueChange).toHaveBeenLastCalledWith(null)
})

test("typed ends move the thumbs and commit on Enter", async () => {
  const onValueChange = vi.fn()
  render(<Price onValueChange={onValueChange} />)
  const min = screen.getByRole("textbox", { name: "Minimum" })
  await userEvent.type(min, "300")
  expect(thumbs()[0]?.getAttribute("aria-valuetext")).toBe("300")
  expect(onValueChange).not.toHaveBeenCalled()
  await userEvent.keyboard("{Enter}")
  expect(onValueChange).toHaveBeenLastCalledWith({ min: 300, max: 1000 })
  expect(screen.getByText("56 results", { selector: "span" })).toBeTruthy()
})

test("typed ends commit when focus leaves the boxes, not when it moves between them", async () => {
  const onValueChange = vi.fn()
  render(<Price onValueChange={onValueChange} />)
  await userEvent.type(screen.getByRole("textbox", { name: "Maximum" }), "450")
  await userEvent.click(screen.getByRole("textbox", { name: "Minimum" }))
  expect(onValueChange).not.toHaveBeenCalled()
  await userEvent.click(document.body)
  expect(onValueChange).toHaveBeenLastCalledWith({ min: 0, max: 450 })
  expect(screen.getByText("About 52 results", { selector: "span" })).toBeTruthy()
})

test("a table gives the distribution to screen readers", () => {
  render(<Price />)
  const table = screen.getByRole("table", { name: "Price distribution" })
  const rows = within(table).getAllByRole("row")
  expect(rows).toHaveLength(11)
  expect(rows[4]?.textContent).toBe("300 – 40020")
})

test("a cancelled change keeps the thumbs where the value is", async () => {
  render(
    <RangeHistogram
      label="Price"
      buckets={buckets}
      defaultValue={null}
      onValueChange={(_value, details) => {
        details.cancel()
      }}
    />,
  )
  const low = thumbs()[0]!
  act(() => {
    low.focus()
  })
  await userEvent.keyboard("{PageUp}")
  expect(low.getAttribute("aria-valuetext")).toBe("0")
})

test("empty, loading and a single value", () => {
  const { rerender } = render(<RangeHistogram label="Price" buckets={[]} />)
  expect(screen.getByText("No values to show")).toBeTruthy()
  expect(thumbs()[0]?.hasAttribute("disabled")).toBe(true)
  rerender(<RangeHistogram label="Price" buckets={[]} loading />)
  expect(screen.getByRole("group", { name: "Price" }).getAttribute("aria-busy")).toBe("true")
  expect(document.querySelectorAll('[data-slot="range-histogram-placeholder"]').length).toBeGreaterThan(0)
  rerender(<RangeHistogram label="Price" buckets={[{ from: 5, to: 5, count: 3 }]} />)
  expect(document.querySelectorAll('[data-slot="range-histogram-bar"]')).toHaveLength(2)
  expect(thumbs()[0]?.hasAttribute("disabled")).toBe(true)
  expect(screen.getByText("3 results", { selector: "span" })).toBeTruthy()
})

test("a bar far above the rest is clipped, with the others on a readable scale", () => {
  render(
    <RangeHistogram
      label="Price"
      buckets={[5, 6, 4, 200, 5].map((count, index) => ({ from: index, to: index + 1, count }))}
    />,
  )
  const bars = [...document.querySelectorAll<HTMLElement>('[data-slot="range-histogram-bar"]')].slice(0, 5)
  expect(bars.map((bar) => bar.hasAttribute("data-clipped"))).toEqual([false, false, false, true, false])
  expect(bars[1]?.style.getPropertyValue("--bar-height")).toBe("75%")
})

test("an agent sets the range by its values, and the thumbs stay out of its way", async () => {
  const onValueChange = vi.fn()
  render(<Price onValueChange={onValueChange} />)
  const entries = agent.snapshot().filter(isOnPage)
  for (const entry of entries) expect(entry.label, `${entry.component} ${entry.ref}`).toBeTruthy()
  const price = entries.find((entry) => entry.label === "Price")
  expect(price?.actions).toEqual(expect.arrayContaining(["setRange", "clear"]))
  expect(entries.some((entry) => entry.component === "slider")).toBe(false)
  const result = await agent.act({ steps: [{ ref: "Price", action: "setRange", args: [200, 500] }] })
  expect(result.ok, result.error?.message).toBe(true)
  expect(onValueChange).toHaveBeenLastCalledWith({ min: 200, max: 500 })
  expect(thumbs()[0]?.getAttribute("aria-valuetext")).toBe("200")
  expect(screen.getByText("About 48 results", { selector: "span" })).toBeTruthy()
  const cleared = await agent.act({ steps: [{ ref: "Price", action: "clear" }] })
  expect(cleared.ok, cleared.error?.message).toBe(true)
  expect(onValueChange).toHaveBeenLastCalledWith(null)
})

test("the scale labels bucket edges, so a tail bucket reads as far as it goes", () => {
  const tail = [...buckets.slice(0, 7), { from: 700, to: 48_000, count: 2 }]
  render(<RangeHistogram label="Price" locale="en-US" buckets={tail} inputs={false} />)
  const ticks = [...document.querySelectorAll("[data-slot=range-histogram-tick]")].map((tick) => tick.textContent)
  expect(ticks).toEqual(["0", "48,000", "400", "200", "600"])
})

const ends = () => document.querySelector("[data-slot=range-histogram-ends]")?.textContent

test("without the number boxes, the ends are written beside the label", () => {
  const { rerender } = render(<RangeHistogram label="Price" locale="en-US" buckets={buckets} inputs={false} />)
  expect(ends()).toBe("0 – 1,000")
  rerender(
    <RangeHistogram label="Price" locale="en-US" buckets={buckets} inputs={false} value={{ min: 200, max: 450 }} />,
  )
  expect(ends()).toBe("200 – 450")
  rerender(<RangeHistogram label="Price" locale="en-US" buckets={buckets} value={{ min: 200, max: 450 }} />)
  expect(ends()).toBeUndefined()
})

test("a drag picks round ends: the largest round step that fits one slider step in that bucket", () => {
  const uneven = [
    { from: 0, to: 10, count: 4 },
    { from: 10, to: 25, count: 6 },
    { from: 25, to: 1000, count: 2 },
  ]
  const scale = rangeScale(uneven, undefined)
  const at = (bucketsIn: number) => scale.valueAt(Math.round(bucketsIn * scale.perBucket))
  expect(at(1.37)).toBe(15.6)
  expect(at(2.5)).toBe(510)
  expect(at(2.997)).toBe(1000)
  expect(rangeScale(uneven, 0.5).valueAt(Math.round(1.37 * scale.perBucket))).toBe(15.5)
})

test("with a step wider than a slider step, each arrow key still moves the end by one step", async () => {
  const user = userEvent.setup({ delay: null })
  const committed: (NumberRange | null)[] = []
  function Stepped() {
    const [value, setValue] = useState<NumberRange | null>(null)
    return (
      <RangeHistogram
        label="Price"
        locale="en-US"
        buckets={buckets}
        step={50}
        value={value}
        onValueChange={(next) => {
          committed.push(next)
          setValue(next)
        }}
      />
    )
  }
  render(<Stepped />)
  const [low, high] = thumbs()
  act(() => {
    low?.focus()
  })
  await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}")
  expect(committed.map((range) => range?.min)).toEqual([50, 100, 150])
  expect(low?.getAttribute("aria-valuetext")).toBe("150")
  act(() => {
    high?.focus()
  })
  await user.keyboard("{ArrowLeft}")
  expect(committed.at(-1)).toEqual({ min: 150, max: 950 })
})

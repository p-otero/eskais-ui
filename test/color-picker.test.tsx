import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { convertColor, parseColor } from "@ui-sdk/core/color"
import { createAgent } from "@ui-sdk/react/agent"
import { expect, test, vi } from "vitest"

import {
  ColorPicker,
  ColorPickerArea,
  ColorPickerAreaCanvas,
  ColorPickerAreaThumb,
  ColorPickerChannelInput,
  ColorPickerEyeDropper,
  ColorPickerInput,
  ColorPickerSlider,
  ColorPickerSliderThumb,
  ColorPickerSwatches,
  ColorPickerSwatchItem,
} from "@/components/ui/color-picker"
import { Field, FieldLabel } from "@/components/ui/field"

import { axeViolations } from "./axe"

const agent = createAgent()
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

function BrandField({ onValueChange }: { onValueChange?: (value: string) => void }) {
  return (
    <Field>
      <FieldLabel>Brand colour</FieldLabel>
      <ColorPicker defaultValue="#0ea5e9" onValueChange={onValueChange} />
    </Field>
  )
}

test("the default layout is an area, a hue slider, a swatch and a named text field", async () => {
  const user = userEvent.setup({ delay: null })
  const onValueChange = vi.fn()
  render(<BrandField onValueChange={onValueChange} />)
  expect(screen.getByRole("group", { name: "Brand colour" })).toBeTruthy()
  expect(screen.getAllByRole("slider").length).toBeGreaterThanOrEqual(2)
  const value = screen.getByRole<HTMLInputElement>("textbox", { name: "Colour value" })
  await user.clear(value)
  await user.type(value, "#ff0000{Enter}")
  expect(onValueChange).toHaveBeenLastCalledWith("#ff0000", expect.objectContaining({ reason: "input-commit" }))
})

test("an oklch picker paints its area on a canvas, and labels translate the text field", () => {
  render(
    <ColorPicker aria-label="Accent" space="oklch" defaultValue="oklch(0.62 0.19 259)" labels={{ value: "Valor" }} />,
  )
  expect(document.querySelector("canvas[data-slot=color-picker-area-canvas]")).not.toBeNull()
  expect(screen.getByRole("textbox", { name: "Valor" })).toBeTruthy()
})

test("an OKLCH area paints its own canvas, mirrored in right to left, and keeps UI SDK's keyboard", async () => {
  const user = userEvent.setup({ delay: null })
  const onValueChange = vi.fn()
  render(
    <ColorPicker aria-label="Accent" space="oklch" defaultValue="oklch(0.5 0.1 250)" onValueChange={onValueChange}>
      <ColorPickerArea>
        <ColorPickerAreaCanvas />
        <ColorPickerAreaThumb />
      </ColorPickerArea>
    </ColorPicker>,
  )
  const canvas = document.querySelector("canvas[data-slot=color-picker-area-canvas]")
  expect(canvas?.getAttribute("aria-hidden")).toBe("true")
  expect(canvas?.className).toContain("rtl:-scale-x-100")
  screen.getByRole("slider", { name: "Chroma and lightness" }).focus()
  await user.keyboard("{ArrowUp}")
  expect(onValueChange).toHaveBeenLastCalledWith(
    "oklch(0.501 0.1 250)",
    expect.objectContaining({ reason: "step-key" }),
  )
})

test("an area on other channels keeps UI SDK's canvas", () => {
  render(
    <ColorPicker aria-label="Background" space="hsl" defaultValue="hsl(220 60% 50%)">
      <ColorPickerArea x="hue" y="lightness">
        <ColorPickerAreaCanvas />
        <ColorPickerAreaThumb />
      </ColorPickerArea>
    </ColorPicker>,
  )
  const canvas = document.querySelector("canvas[data-slot=color-picker-area-canvas]")
  expect(canvas).not.toBeNull()
  expect(canvas?.className).not.toContain("rtl:-scale-x-100")
})

test("presets select the matching colour, and channel inputs edit one channel", async () => {
  const user = userEvent.setup({ delay: null })
  const onValueChange = vi.fn()
  render(
    <ColorPicker
      aria-label="Label colour"
      space="srgb"
      format="hex"
      defaultValue="#0000ff"
      onValueChange={onValueChange}
    >
      <ColorPickerSwatches aria-label="Presets">
        {["#ef4444", "#0000ff"].map((preset) => (
          <ColorPickerSwatchItem key={preset} value={preset} />
        ))}
      </ColorPickerSwatches>
      <ColorPickerChannelInput channel="red" />
      <ColorPickerEyeDropper />
    </ColorPicker>,
  )
  const items = document.querySelectorAll("[data-slot=color-picker-swatch-item]")
  expect(items[1]?.hasAttribute("data-selected")).toBe(true)
  await user.click(items[0]!)
  expect(onValueChange).toHaveBeenLastCalledWith("#ef4444", expect.objectContaining({ reason: "item-press" }))
  expect(screen.getByRole("button", { name: "Pick a colour from the screen", hidden: true })).toBeTruthy()
})

test("no axe violations", async () => {
  const { container } = render(
    <main>
      <BrandField />
    </main>,
  )
  expect(await axeViolations(container)).toEqual([])
})

test("an agent finds the picker by its label and sets a colour", async () => {
  const onValueChange = vi.fn()
  render(<BrandField onValueChange={onValueChange} />)
  await settle()
  const components = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.component !== "more" && entry.component !== "closed")
  for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  const entry = components.find((component) => component.label === "Brand colour")
  expect(entry?.actions).toEqual(expect.arrayContaining(["setValue"]))
  const result = await act(() => agent.act({ steps: [{ ref: "Brand colour", action: "setValue", args: ["#22c55e"] }] }))
  expect(result.ok, result.error?.message).toBe(true)
  expect(onValueChange).toHaveBeenLastCalledWith("#22c55e", expect.objectContaining({ source: "agent" }))
})

function OklchPicker(props: { onValueChange?: (value: string, details: { reason: string }) => void }) {
  return (
    <ColorPicker aria-label="Accent" space="oklch" defaultValue="oklch(0.62 0.19 259)" {...props}>
      <ColorPickerArea>
        <ColorPickerAreaCanvas />
        <ColorPickerAreaThumb />
      </ColorPickerArea>
      <ColorPickerSlider channel="hue">
        <ColorPickerSliderThumb />
      </ColorPickerSlider>
      <ColorPickerInput aria-label="Value" />
    </ColorPicker>
  )
}

const areaThumb = () => screen.getByRole("slider", { name: "Chroma and lightness" })
const areaX = () => Number(areaThumb().style.getPropertyValue("--area-x"))
const valueText = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Value" }).value

function inSrgb(value: string) {
  const color = parseColor(value)
  return (
    !!color && convertColor(color, "srgb").coords.every((channel) => (channel ?? 0) > -1e-3 && (channel ?? 0) < 1.001)
  )
}

test("End past the gamut's edge leaves the area thumb at the end, and the value is the closest colour inside", async () => {
  const user = userEvent.setup({ delay: null })
  const onValueChange = vi.fn()
  render(<OklchPicker onValueChange={onValueChange} />)
  areaThumb().focus()
  await user.keyboard("{End}")
  expect(areaX()).toBe(1)
  expect(inSrgb(valueText())).toBe(true)
  await user.keyboard("{Home}")
  expect(areaX()).toBe(0)
  await user.keyboard("{End}")
  expect(areaX()).toBe(1)
  await user.keyboard("{ArrowDown}")
  expect(areaX()).toBe(1)
  expect(inSrgb(valueText())).toBe(true)
  expect(onValueChange.mock.calls.map(([, details]) => details.reason)).not.toContain("imperative")
})

test("a hue step keeps the area thumb past the edge and the hue thumb at the end", async () => {
  const user = userEvent.setup({ delay: null })
  render(<OklchPicker />)
  areaThumb().focus()
  await user.keyboard("{End}")
  const hue = screen.getByRole("slider", { name: "Hue" })
  hue.focus()
  await user.keyboard("{ArrowLeft}")
  expect(areaX()).toBe(1)
  await user.keyboard("{End}")
  expect(hue.getAttribute("aria-valuenow")).toBe("360")
  expect(areaX()).toBe(1)
  expect(inSrgb(valueText())).toBe(true)
})

function renderDraggable() {
  const onValueChange = vi.fn()
  const onValueCommit = vi.fn()
  render(
    <ColorPicker
      aria-label="Accent"
      space="oklch"
      defaultValue="oklch(0.62 0.19 259)"
      onValueChange={onValueChange}
      onValueCommit={onValueCommit}
    >
      <ColorPickerArea>
        <ColorPickerAreaThumb />
      </ColorPickerArea>
    </ColorPicker>,
  )
  const area = document.querySelector<HTMLElement>("[data-slot=color-picker-area]")!
  area.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 200, height: 100 })
  area.setPointerCapture = () => {}
  area.releasePointerCapture = () => {}
  area.hasPointerCapture = () => true
  const pointer = { pointerId: 1, button: 0, buttons: 1, isPrimary: true, pointerType: "mouse" }
  return {
    onValueChange,
    onValueCommit,
    down: (clientX: number) => fireEvent.pointerDown(area, { ...pointer, clientX, clientY: 50 }),
    move: (clientX: number) => fireEvent.pointerMove(area, { ...pointer, clientX, clientY: 50 }),
    up: (clientX: number) => fireEvent.pointerUp(area, { ...pointer, buttons: 0, clientX, clientY: 50 }),
  }
}

const nextFrame = () => act(() => new Promise((resolve) => requestAnimationFrame(resolve)))

test("a drag past the right edge leaves the thumb there when the pointer lifts", async () => {
  const { onValueChange, onValueCommit, down, move, up } = renderDraggable()
  down(100)
  move(260)
  await nextFrame()
  expect(areaX()).toBe(1)
  up(260)
  expect(areaX()).toBe(1)
  const committed = onValueCommit.mock.lastCall?.[0] as string
  expect(inSrgb(committed)).toBe(true)
  expect(onValueChange).toHaveBeenLastCalledWith(committed, expect.anything())
})

test("a pointer that lifts in the frame it reached the edge leaves the thumb there too", () => {
  const { onValueCommit, down, move, up } = renderDraggable()
  down(100)
  move(260)
  up(260)
  expect(areaX()).toBe(1)
  expect(inSrgb(onValueCommit.mock.lastCall?.[0] as string)).toBe(true)
})

test("a gamut of false holds any colour, so nothing moves back", async () => {
  const user = userEvent.setup({ delay: null })
  render(
    <ColorPicker aria-label="Accent" space="oklch" gamut={false} defaultValue="oklch(0.62 0.19 259)">
      <ColorPickerArea>
        <ColorPickerAreaThumb />
      </ColorPickerArea>
      <ColorPickerInput aria-label="Value" />
    </ColorPicker>,
  )
  areaThumb().focus()
  await user.keyboard("{End}")
  expect(areaX()).toBe(1)
  expect(valueText()).toBe("oklch(0.62 0.4 259)")
})

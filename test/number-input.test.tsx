import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { expect, test, vi } from "vitest"

import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputUnit,
} from "@/components/ui/number-input"

import { axeViolations } from "./axe"

const agent = createAgent()
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

function SeatsField({ onValueChange }: { onValueChange?: (value: number | null) => void }) {
  return (
    <Field>
      <FieldLabel>Seats</FieldLabel>
      <NumberInput defaultValue={2} min={1} max={10} onValueChange={onValueChange}>
        <NumberInputGroup>
          <NumberInputDecrement />
          <NumberInputControl />
          <NumberInputIncrement />
        </NumberInputGroup>
      </NumberInput>
    </Field>
  )
}

const seats = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Seats" })

test("the field label names the input and the step buttons have overridable names", () => {
  render(
    <>
      <SeatsField />
      <NumberInput defaultValue={1}>
        <NumberInputGroup>
          <NumberInputDecrement aria-label="Menos" />
          <NumberInputControl aria-label="Copias" />
          <NumberInputIncrement aria-label="Más" />
        </NumberInputGroup>
      </NumberInput>
    </>,
  )
  expect(seats().value).toBe("2")
  expect(screen.getByRole("button", { name: "Decrease" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Increase" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Más" })).toBeTruthy()
})

test("arrows step, the buttons step, and min stops it, each with its reason", async () => {
  const user = userEvent.setup({ delay: null })
  const onValueChange = vi.fn()
  render(<SeatsField onValueChange={onValueChange} />)
  await user.tab()
  expect(document.activeElement).toBe(seats())
  await user.keyboard("{ArrowUp}")
  expect(onValueChange).toHaveBeenLastCalledWith(3, expect.objectContaining({ reason: "step-key" }))
  await user.click(screen.getByRole("button", { name: "Decrease" }))
  expect(onValueChange).toHaveBeenLastCalledWith(2, expect.objectContaining({ reason: "decrement-press" }))
  await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}")
  expect(seats().value).toBe("1")
  expect(screen.getByRole("button", { name: "Decrease" }).hasAttribute("data-disabled")).toBe(true)
})

test("typed text commits clamped on Enter", async () => {
  const user = userEvent.setup({ delay: null })
  render(<SeatsField />)
  await user.clear(seats())
  await user.type(seats(), "42{Enter}")
  expect(seats().value).toBe("10")
})

test("no axe violations", async () => {
  const { container } = render(
    <main>
      <SeatsField />
    </main>,
  )
  expect(await axeViolations(container)).toEqual([])
})

test("an agent finds the number input and sets it", async () => {
  const onValueChange = vi.fn()
  render(<SeatsField onValueChange={onValueChange} />)
  await settle()
  const components = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.component !== "more" && entry.component !== "closed")
  for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  const entry = components.find((component) => component.label === "Seats")
  expect(entry?.actions).toEqual(expect.arrayContaining(["setValue", "increment", "decrement"]))

  const result = await act(() => agent.act({ steps: [{ ref: "Seats", action: "setValue", args: [5] }] }))
  expect(result.ok, result.error?.message).toBe(true)
  expect(seats().value).toBe("5")
  expect(onValueChange).toHaveBeenLastCalledWith(5, expect.objectContaining({ source: "agent" }))
})

test("a unit beside the number describes it, beside the field's own description", async () => {
  const { container } = render(
    <main>
      <Field>
        <FieldLabel>Weight</FieldLabel>
        <NumberInput defaultValue={80}>
          <NumberInputGroup>
            <NumberInputControl />
            <NumberInputUnit>kg</NumberInputUnit>
          </NumberInputGroup>
        </NumberInput>
        <FieldDescription>Without the bar.</FieldDescription>
      </Field>
    </main>,
  )
  await settle()
  const ids = screen.getByRole("textbox", { name: "Weight" }).getAttribute("aria-describedby")?.split(" ") ?? []
  const descriptions = ids.map((id) => document.getElementById(id)?.textContent)
  expect(descriptions).toEqual(expect.arrayContaining(["kg", "Without the bar."]))
  expect(await axeViolations(container)).toEqual([])
})

test("without a unit, the control has no description of its own", async () => {
  render(<SeatsField />)
  await settle()
  expect(seats().getAttribute("aria-describedby")).toBeNull()
})

test("in es-ES a comma is the decimal separator, on a decimal keypad", async () => {
  const user = userEvent.setup({ delay: null })
  const onValueChange = vi.fn()
  render(
    <NumberInput locale="es-ES" step={0.5} defaultValue={62.5} onValueChange={onValueChange}>
      <NumberInputGroup>
        <NumberInputControl aria-label="Peso" inputMode="decimal" />
        <NumberInputUnit>kg</NumberInputUnit>
      </NumberInputGroup>
    </NumberInput>,
  )
  const weight = screen.getByRole<HTMLInputElement>("textbox", { name: "Peso" })
  expect(weight.inputMode).toBe("decimal")
  expect(weight.value).toBe("62,5")
  await user.clear(weight)
  await user.type(weight, "80,5{Enter}")
  expect(onValueChange).toHaveBeenLastCalledWith(80.5, expect.anything())
  expect(weight.value).toBe("80,5")
})

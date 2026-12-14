import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { describe, expect, test, vi } from "vitest"

import { Field, FieldLabel } from "@/components/ui/field"
import {
  createNumberInputController,
  NumberInput,
  NumberInputControl,
  NumberInputGroup,
  NumberInputIncrement,
  type NumberInputProps,
} from "@/components/ui/number-input"

const agent = createAgent()
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

function Cost(props: NumberInputProps) {
  return (
    <Field>
      <FieldLabel>Cost</FieldLabel>
      <NumberInput name="cost" locale="en-US" snap={false} {...props}>
        <NumberInputGroup>
          <NumberInputControl />
          <NumberInputIncrement />
        </NumberInputGroup>
      </NumberInput>
    </Field>
  )
}

function ControlledCost({ initial = null, onValueChange, ...props }: NumberInputProps & { initial?: number | null }) {
  const [value, setValue] = useState<number | null>(initial)
  return (
    <Cost
      {...props}
      value={value}
      onValueChange={(next, details) => {
        onValueChange?.(next, details)
        setValue(next)
      }}
    />
  )
}

const forms = [
  ["uncontrolled", Cost],
  ["controlled", ControlledCost],
] as const

const cost = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Cost" })
const submitted = () => document.querySelector<HTMLInputElement>("input[name=cost]")?.value

async function typeIn(text: string) {
  const user = userEvent.setup({ delay: null })
  await user.clear(cost())
  await user.type(cost(), text)
  return user
}

describe.each(forms)("%s, with snap={false}", (_name, CostField) => {
  test.each([
    ["0.15", "0.15", "0.15"],
    ["12.34", "12.34", "12.34"],
    ["2.6", "2.6", "2.6"],
    ["-0.075", "-0.075", "-0.075"],
    ["0.123456", "0.123456", "0.123456"],
    ["1234.5", "1234.5", "1,234.5"],
  ])("typing %s and leaving keeps it", async (typed, value, shown) => {
    const onValueChange = vi.fn()
    const onValueCommit = vi.fn()
    render(<CostField onValueChange={onValueChange} onValueCommit={onValueCommit} />)
    const user = await typeIn(typed)
    await user.tab()
    expect(submitted()).toBe(value)
    expect(cost().value).toBe(shown)
    expect(onValueChange).toHaveBeenLastCalledWith(Number(value), expect.anything())
    expect(onValueCommit).toHaveBeenLastCalledWith(Number(value), expect.anything())
  })

  test("Enter keeps it, and so does leaving after Enter", async () => {
    render(<CostField min={0.01} />)
    const user = await typeIn("0.15{Enter}")
    expect(submitted()).toBe("0.15")
    await user.tab()
    expect(submitted()).toBe("0.15")
    expect(cost().value).toBe("0.15")
  })

  test("a paste keeps it, in es-ES with either separator", async () => {
    render(<CostField locale="es-ES" />)
    const user = userEvent.setup({ delay: null })
    await user.click(cost())
    await user.paste("12,34")
    await user.tab()
    expect(submitted()).toBe("12.34")
    expect(cost().value).toBe("12,34")
    await typeIn("6.25")
    await user.tab()
    expect(submitted()).toBe("6.25")
    expect(cost().value).toBe("6,25")
  })

  test.each([
    ["9", "2.75"],
    ["0", "0.01"],
  ])("typing %s past a bound goes to that bound, not to a step inside it", async (typed, value) => {
    const onValueCommit = vi.fn()
    render(<CostField min={0.01} max={2.75} onValueCommit={onValueCommit} />)
    const user = await typeIn(typed)
    await user.tab()
    expect(submitted()).toBe(value)
    expect(cost().value).toBe(value)
    expect(onValueCommit).toHaveBeenLastCalledWith(Number(value), expect.anything())
  })

  test("the bounds also hold for text read with the other separator", async () => {
    render(<CostField locale="es-ES" max={2.75} />)
    const user = await typeIn("6.2")
    await user.tab()
    expect(submitted()).toBe("2.75")
    expect(cost().value).toBe("2,75")
  })

  test("the arrows and the buttons move by 1, or by the step", async () => {
    const { unmount } = render(<CostField />)
    let user = await typeIn("12.34")
    await user.keyboard("{ArrowUp}")
    expect(submitted()).toBe("13")
    await user.click(screen.getByRole("button", { name: "Increase" }))
    expect(submitted()).toBe("14")
    unmount()
    render(<CostField step={0.25} />)
    user = await typeIn("1.1")
    await user.tab()
    expect(submitted()).toBe("1.1")
    await user.click(cost())
    await user.keyboard("{ArrowUp}")
    expect(submitted()).toBe("1.25")
  })

  test("an agent sets it as given, and the app hears it's an agent", async () => {
    const onValueChange = vi.fn()
    render(<CostField locale="es-ES" min={0.01} onValueChange={onValueChange} />)
    await settle()
    for (const value of [0.15, 1, 1.234, 12.34, 1234.5]) {
      const result = await act(() => agent.act({ steps: [{ ref: "Cost", action: "setValue", args: [value] }] }))
      expect(result.ok, result.error?.message).toBe(true)
      expect(submitted()).toBe(String(value))
      expect(onValueChange).toHaveBeenLastCalledWith(value, expect.objectContaining({ source: "agent" }))
    }
    const cleared = await agent.act({ steps: [{ ref: "Cost", action: "setValue", args: [null] }] })
    expect(cleared.ok, cleared.error?.message).toBe(true)
    await waitFor(() => expect(submitted()).toBe(""))
  })

  test("an agent's step still moves by 1", async () => {
    render(<CostField />)
    await typeIn("12.34")
    await settle()
    const result = await act(() => agent.act({ steps: [{ ref: "Cost", action: "increment" }] }))
    expect(result.ok, result.error?.message).toBe(true)
    expect(submitted()).toBe("13")
  })

  test("the app's own controller sets it as given, clamped to the bounds", async () => {
    const controller = createNumberInputController()
    render(<CostField controller={controller} max={2.75} />)
    act(() => void controller.setValue(0.15))
    expect(controller.getValue()).toBe(0.15)
    act(() => void controller.setValue(9))
    expect(controller.getValue()).toBe(2.75)
  })
})

test("a change the app cancels leaves the value, and the setter says so", async () => {
  const controller = createNumberInputController()
  render(<Cost defaultValue={1} controller={controller} onValueChange={(_value, details) => details.cancel()} />)
  let changed: boolean | undefined
  act(() => {
    changed = controller.setValue(0.15)
  })
  expect(changed).toBe(false)
  expect(submitted()).toBe("1")
})

test("a saved value shows every decimal it has, on a decimal keypad", () => {
  render(<Cost defaultValue={0.12345} min={0} />)
  expect(cost().value).toBe("0.12345")
  expect(cost().inputMode).toBe("decimal")
})

test("a format's own digits still apply to what shows", async () => {
  render(<Cost format={{ style: "currency", currency: "USD" }} />)
  const user = await typeIn("12.5")
  await user.tab()
  expect(submitted()).toBe("12.5")
  expect(cost().value).toBe("$12.50")
})

test("by default a number still snaps to its step", async () => {
  render(<Cost snap defaultValue={1} />)
  const user = await typeIn("12.34")
  await user.tab()
  expect(submitted()).toBe("12")
})

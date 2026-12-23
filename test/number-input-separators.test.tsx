import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, expect, test, vi } from "vitest"

import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { NumberInput, NumberInputControl, NumberInputGroup, type NumberInputProps } from "@/components/ui/number-input"
import { readAnnouncements, resetAnnouncer } from "@/lib/test-utils"

const agent = createAgent()
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

afterEach(() => resetAnnouncer())

function Weight(props: NumberInputProps) {
  return (
    <form onSubmit={(event) => event.preventDefault()}>
      <Field>
        <FieldLabel>Weight</FieldLabel>
        <NumberInput name="weight" defaultValue={1} step={0.001} {...props}>
          <NumberInputGroup>
            <NumberInputControl />
          </NumberInputGroup>
        </NumberInput>
        <FieldError />
      </Field>
    </form>
  )
}

const weight = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Weight" })
const submitted = () => document.querySelector<HTMLInputElement>("input[name=weight]")?.value

async function typeIn(text: string) {
  const user = userEvent.setup({ delay: null })
  await user.clear(weight())
  await user.type(weight(), text)
  return user
}

test.each([
  ["es-ES", "6.2", 6.2, "6,2"],
  ["es-ES", "6,25", 6.25, "6,25"],
  ["es-ES", "1.234", 1234, "1234"],
  ["es-ES", "1.234,5", 1234.5, "1234,5"],
  ["en-US", "6,2", 6.2, "6.2"],
  ["en-US", "1,234", 1234, "1,234"],
  ["de-CH", "1,5", 1.5, "1.5"],
  ["fr-FR", "6.2", 6.2, "6,2"],
])("in %s, typing %s and leaving commits %d, shown as %s", async (locale, typed, value, shown) => {
  const onValueCommit = vi.fn()
  render(<Weight locale={locale} onValueCommit={onValueCommit} />)
  const user = await typeIn(typed)
  expect(weight().value).toBe(typed)
  await user.tab()
  expect(weight().value).toBe(shown)
  expect(submitted()).toBe(String(value))
  expect(onValueCommit).toHaveBeenLastCalledWith(value, expect.anything())
  expect(weight().getAttribute("aria-invalid")).toBeNull()
})

test("in es-ES the dot typed as a decimal never reaches the app as a group separator", async () => {
  const onValueChange = vi.fn()
  render(<Weight locale="es-ES" onValueChange={onValueChange} />)
  const user = await typeIn("6.2")
  expect(onValueChange.mock.calls.map(([value]) => value)).toEqual([null, 6])
  await user.keyboard("{Enter}")
  expect(onValueChange).toHaveBeenLastCalledWith(6.2, expect.anything())
  expect(onValueChange.mock.calls.map(([value]) => value)).not.toContain(62)
  expect(weight().value).toBe("6,2")
})

test("a paste with the other separator reads like typing it", async () => {
  render(<Weight locale="es-ES" />)
  const user = userEvent.setup({ delay: null })
  await user.clear(weight())
  await user.paste("2.75")
  expect(weight().value).toBe("2.75")
  await user.tab()
  expect(weight().value).toBe("2,75")
  expect(submitted()).toBe("2.75")
})

test("the arrow keys step from what the typed text means", async () => {
  render(<Weight locale="es-ES" step={0.1} />)
  const user = await typeIn("6.2")
  await user.keyboard("{ArrowUp}")
  expect(weight().value).toBe("6,3")
  expect(submitted()).toBe("6.3")
})

test("bounds and the step still apply to text read with the other separator", async () => {
  render(<Weight locale="en-US" min={0} max={10} step={0.5} />)
  const user = await typeIn("6,2")
  await user.tab()
  expect(weight().value).toBe("6")
  await user.clear(weight())
  await user.type(weight(), "12,5{Enter}")
  expect(weight().value).toBe("10")
})

test("a currency, a percent and a negative number keep working", async () => {
  const { unmount } = render(<Weight locale="es-ES" format={{ style: "currency", currency: "EUR" }} step={0.01} />)
  let user = await typeIn("-6.25")
  await user.tab()
  expect(submitted()).toBe("-6.25")
  expect(weight().value).toMatch(/^-6,25\s€$/)
  unmount()
  render(<Weight locale="es-ES" format={{ style: "percent", maximumFractionDigits: 1 }} step={0.001} />)
  user = await typeIn("12.5")
  await user.tab()
  expect(submitted()).toBe("0.125")
})

const groupSeparator = (locale: string) =>
  // oxlint-disable-next-line p-otero/no-loose-semantic-literals -- Intl's name for the thousands separator, not a field's type
  new Intl.NumberFormat(locale).formatToParts(1234).find((part) => part.type === "group")?.value ?? ""

test.each([
  ["fr-FR", "1.234", "1 234,5"],
  ["de-CH", "1,234", `1${groupSeparator("de-CH")}234.5`],
  ["es-ES", "12.34.5", "1.234,5"],
])(
  "in %s, %s stays as typed and invalid, with no value committed, and the error is shown and announced",
  async (locale, typed, example) => {
    const onValueCommit = vi.fn()
    render(<Weight locale={locale} defaultValue={7} onValueCommit={onValueCommit} />)
    const user = userEvent.setup({ delay: null })
    await user.click(weight())
    await user.keyboard(`{Control>}a{/Control}${typed}`)
    await user.tab()
    expect(weight().value).toBe(typed)
    expect(document.activeElement).not.toBe(weight())
    expect(weight().getAttribute("aria-invalid")).toBe("true")
    const message = `Enter a number like ${example.replace(" ", " ")}.`
    expect(weight().validationMessage).toBe(message)
    const error = document.querySelector("[data-slot=field-error]")!
    expect(error.textContent).toBe(message)
    expect(weight().getAttribute("aria-describedby")).toContain(error.id)
    await vi.waitFor(() => expect(readAnnouncements().assertive).toBe(message))
    expect(onValueCommit).not.toHaveBeenCalled()
    expect(weight().form?.checkValidity()).toBe(false)

    await user.keyboard("{ArrowUp}")
    expect(weight().value).toBe(typed)

    await user.click(weight())
    await user.keyboard("{Control>}a{/Control}5{Enter}")
    expect(weight().getAttribute("aria-invalid")).toBeNull()
    expect(weight().validationMessage).toBe("")
    expect(document.querySelector("[data-slot=field-error]")).toBeNull()
    expect(submitted()).toBe("5")
  },
)

test("an agent's setValue clears text that couldn't be read", async () => {
  render(<Weight locale="fr-FR" />)
  const user = await typeIn("1.234")
  await user.tab()
  expect(weight().getAttribute("aria-invalid")).toBe("true")
  await settle()
  const result = await act(() => agent.act({ steps: [{ ref: "Weight", action: "setValue", args: [2.5] }] }))
  expect(result.ok, result.error?.message).toBe(true)
  expect(weight().value).toBe("2,5")
  expect(weight().getAttribute("aria-invalid")).toBeNull()
  expect(weight().validationMessage).toBe("")
})

test("the message is the app's own, in its language", async () => {
  render(<Weight locale="fr-FR" unreadableMessage={(example) => `Saisissez un nombre comme ${example}.`} />)
  const user = await typeIn("1.234")
  await user.tab()
  expect(weight().validationMessage).toBe("Saisissez un nombre comme 1 234,5.")
})

test("outside a Field it still marks the control invalid", async () => {
  render(
    <NumberInput locale="fr-FR" defaultValue={1}>
      <NumberInputGroup>
        <NumberInputControl aria-label="Weight" />
      </NumberInputGroup>
    </NumberInput>,
  )
  const user = await typeIn("1.234")
  await user.tab()
  expect(weight().getAttribute("aria-invalid")).toBe("true")
})

test("an IME's composition isn't read until it ends", async () => {
  render(<Weight locale="es-ES" />)
  fireEvent.compositionStart(weight())
  fireEvent.keyDown(weight(), { key: "Enter", isComposing: true })
  expect(weight().getAttribute("aria-invalid")).toBeNull()
  expect(weight().value).toBe("1")
})

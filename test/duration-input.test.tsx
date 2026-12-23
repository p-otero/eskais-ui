import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { checkServer, mount } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { expect, test, vi } from "vitest"
import { z } from "zod"

import { DurationInput, type DurationInputProps } from "@/components/ui/duration-input"
import { durationInput } from "@/components/ui/duration-input-primitive"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Form, FormActions, FormField } from "@/components/ui/form"
import { formatDuration, parseDuration, type DurationTextOptions, ParsedDurationKind } from "@/lib/duration-text"

import { axeViolations } from "./axe"

const agent = createAgent()
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

const text = {
  invalid: "Use a time like 1:30",
  tooShort: (min: string) => `At least ${min}`,
  tooLong: (max: string) => `At most ${max}`,
}

function Length(props: Partial<DurationInputProps>) {
  return (
    <Field>
      <FieldLabel>Length</FieldLabel>
      <DurationInput text={text} {...props} />
      <FieldError />
    </Field>
  )
}

const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Length" })
const hidden = () => document.querySelector<HTMLInputElement>('input[type="hidden"]')

test.each<[string, DurationTextOptions, number | string]>([
  ["6230", {}, 3750],
  ["1:02:30", {}, 3750],
  ["62:30", {}, 3750],
  ["90", {}, 90],
  ["5", {}, 5],
  ["130", {}, 90],
  ["12345", {}, 5025],
  ["0", {}, 0],
  ["1:5", {}, 65],
  ["1.02.30", {}, 3750],
  ["1 02 30", {}, 3750],
  [" 62 : 30 ", {}, 3750],
  ["٦٢:٣٠", {}, 3750],
  ["６２３０", {}, 3750],
  ["", {}, "empty"],
  ["  ", {}, "empty"],
  ["90", { bareNumber: "minutes" }, 5400],
  ["90", { bareNumber: "seconds" }, 90],
  ["1:30", { bareNumber: "minutes" }, 90],
  ["6230", { units: "ms" }, 3750],
  ["12345", { units: "ms" }, 7425],
  ["1:02:30", { units: "ms" }, "invalid"],
  ["1:90", {}, "invalid"],
  ["1:75:00", {}, "invalid"],
  ["1:123", {}, "invalid"],
  ["1,30", {}, "invalid"],
  ["-5", {}, "invalid"],
  ["1:", {}, "invalid"],
  [":30", {}, "invalid"],
  ["1h", {}, "invalid"],
  ["1:02:30:00", {}, "invalid"],
  ["1234567890", {}, "invalid"],
])("%j with %j reads as %s", (typed, options, expected) => {
  const parsed = parseDuration(typed, options)
  expect(parsed.kind === ParsedDurationKind.duration ? parsed.seconds : parsed.kind).toBe(expected)
})

test("formats hours only past sixty minutes, or never with ms", () => {
  expect([0, 5, 90, 3750].map((seconds) => formatDuration(seconds))).toEqual(["0:00", "0:05", "1:30", "1:02:30"])
  expect(formatDuration(3750, "ms")).toBe("62:30")
})

test("digits fill from the right, stay as typed until blur, then show and say the time", async () => {
  const user = userEvent.setup({ delay: null })
  const onValueChange = vi.fn()
  render(<Length onValueChange={onValueChange} />)
  expect(field().inputMode).toBe("numeric")
  await user.type(field(), "6230")
  expect(field().value).toBe("6230")
  expect(onValueChange).toHaveBeenLastCalledWith(3750, expect.objectContaining({ reason: "input-change" }))
  await user.tab()
  expect(field().value).toBe("1:02:30")
  await vi.waitFor(() => expect(document.body.textContent).toContain("1:02:30"))
})

test("ninety typed as digits normalises to 1:30 on blur, and on Enter", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Length text={{ ...text, duration: (seconds) => `${String(seconds)} seconds in all` }} />)
  await user.type(field(), "90{Tab}")
  expect(field().value).toBe("1:30")
  await vi.waitFor(() => expect(document.body.textContent).toContain("90 seconds in all"))
  await user.clear(field())
  await user.type(field(), "75{Enter}")
  expect(field().value).toBe("1:15")
})

test.each(["1:90", "soon", "1h"])("%s stays as typed, invalid, with null as the value", async (typed) => {
  const user = userEvent.setup({ delay: null })
  const onValueChange = vi.fn()
  render(<Length name="length" defaultValue={60} onValueChange={onValueChange} />)
  await user.clear(field())
  await user.type(field(), typed)
  expect(field().getAttribute("aria-invalid")).toBeNull()
  await user.tab()
  expect(field().value).toBe(typed)
  expect(field().getAttribute("aria-invalid")).toBe("true")
  expect(field().validationMessage).toBe("Use a time like 1:30")
  expect(onValueChange).toHaveBeenLastCalledWith(null, expect.anything())
  expect(hidden()?.value).toBe("")
})

test("a value outside the bounds is kept and flagged, not clamped", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Length min={60} max={600} name="length" />)
  await user.type(field(), "30{Tab}")
  expect(field().value).toBe("0:30")
  expect(hidden()?.value).toBe("30")
  expect(field().getAttribute("aria-invalid")).toBe("true")
  expect(field().validationMessage).toBe("At least 1:00")
  await user.clear(field())
  await user.type(field(), "2000{Tab}")
  expect(field().validationMessage).toBe("At most 10:00")
  await user.clear(field())
  await user.type(field(), "500{Tab}")
  expect(field().getAttribute("aria-invalid")).toBeNull()
  expect(field().checkValidity()).toBe(true)
})

test("controlled: a new value replaces the text; a refused one puts the value's text back", async () => {
  const user = userEvent.setup({ delay: null })
  const { rerender } = render(<Length value={90} />)
  expect(field().value).toBe("1:30")
  rerender(<Length value={120} />)
  expect(field().value).toBe("2:00")
  await user.type(field(), "0{Tab}")
  expect(field().value).toBe("2:00")
})

test("a native form submits whole seconds, and reset returns to the default", async () => {
  const user = userEvent.setup({ delay: null })
  const submitted = vi.fn()
  render(
    <form
      onSubmit={(event) => {
        event.preventDefault()
        submitted(Object.fromEntries(new FormData(event.currentTarget)))
      }}
    >
      <Length name="length" defaultValue={45} />
      <button type="submit">Save</button>
      <button type="reset">Reset</button>
    </form>,
  )
  await user.clear(field())
  await user.type(field(), "130")
  await user.click(screen.getByRole("button", { name: "Save" }))
  expect(submitted).toHaveBeenLastCalledWith({ length: "90" })
  await user.clear(field())
  await user.type(field(), "x")
  await user.click(screen.getByRole("button", { name: "Save" }))
  expect(submitted).toHaveBeenCalledTimes(1)
  await user.click(screen.getByRole("button", { name: "Reset" }))
  expect(field().value).toBe("0:45")
  expect(hidden()?.value).toBe("45")
})

test("in a Form: text that isn't a duration reaches the schema, shows its error, and a fixed one submits seconds", async () => {
  const user = userEvent.setup({ delay: null })
  const onSubmit = vi.fn()
  render(
    <Form
      schema={z.object({ length: z.number("Not a time").min(60, "At least a minute").nullable() })}
      defaultValues={{ length: null }}
      onSubmit={onSubmit}
    >
      <FormField name="length" label="Length" labelPlacement="in">
        <DurationInput text={text} />
      </FormField>
      <FormActions labels={{ submit: "Save" }} />
    </Form>,
  )
  await user.type(field(), "soon")
  await user.click(screen.getByRole("button", { name: "Save" }))
  await screen.findByText("Not a time")
  expect(onSubmit).not.toHaveBeenCalled()
  expect(field().value).toBe("soon")
  await user.clear(field())
  await user.type(field(), "45{Tab}")
  await user.click(screen.getByRole("button", { name: "Save" }))
  await screen.findByText("At least a minute")
  await user.clear(field())
  await user.type(field(), "130{Tab}")
  expect(field().value).toBe("1:30")
  await user.click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ length: 90 }, expect.anything()))
})

test("a label inside the field floats with it", () => {
  render(
    <Field labelPlacement="in">
      <FieldLabel>Length</FieldLabel>
      <DurationInput text={text} />
    </Field>,
  )
  expect(field().placeholder).toBe(" ")
  expect(field().closest('[data-slot="field"]')?.className).toContain("[data-slot=duration-input]")
})

test("disabled by its field", () => {
  render(
    <Field disabled>
      <FieldLabel>Length</FieldLabel>
      <DurationInput name="length" text={text} defaultValue={60} />
    </Field>,
  )
  expect(field().disabled).toBe(true)
  expect(hidden()?.disabled).toBe(true)
})

test("renders on the server and hydrates cleanly", async () => {
  checkServer(durationInput, { defaultValue: 3750 }, `<root type="text" aria-label="Length"></root>`)
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  const container = document.createElement("div")
  document.body.append(container)
  const element = <Length name="length" defaultValue={3750} />
  container.innerHTML = renderToString(element)
  expect(container.querySelector("input")?.getAttribute("value")).toBe("1:02:30")
  const root = await act(async () => hydrateRoot(container, element))
  expect(error).not.toHaveBeenCalled()
  act(() => root.unmount())
  container.remove()
  error.mockRestore()
})

test("no axe violations", async () => {
  const { container } = render(
    <main>
      <Length defaultValue={90} />
    </main>,
  )
  expect(await axeViolations(container)).toEqual([])
})

function Controlled() {
  const [value, setValue] = useState<number | null>(60)
  return (
    <Length
      value={value}
      onValueChange={(next, details) => {
        if (next === 999) details.cancel()
        else setValue(next)
      }}
    />
  )
}

test("an agent sets seconds or a time; other values and a refusal fail with why", async () => {
  render(<Controlled />)
  await settle()
  const run = (value: unknown, action = "setValue") => agent.act({ steps: [{ ref: "Length", action, args: [value] }] })
  const entry = agent.snapshot().find((component) => component.label === "Length")
  expect(entry?.actions).toEqual(["setValue", "setText"])
  expect((await run(90)).ok).toBe(true)
  expect(field().value).toBe("1:30")
  expect((await run("1:02:30", "setText")).ok).toBe(true)
  expect(field().value).toBe("1:02:30")
  expect((await run(1.5)).error?.message).toContain("setValue takes whole seconds")
  expect((await run("soon", "setText")).error?.message).toContain("setText takes a time like 1:30")
  expect((await run(999)).error?.message).toContain("setValue was refused by the app.")
  expect(field().value).toBe("1:02:30")
})

test.each(["disabled", "readOnly"])("an agent can't set a %s one", async (state) => {
  const view = mount(
    durationInput,
    { [state]: true, defaultValue: 60 },
    `<root type="text" aria-label="Length that is ${state}"></root>`,
  )
  try {
    const result = await agent.act({ steps: [{ ref: `Length that is ${state}`, action: "setValue", args: [90] }] })
    expect(result.error?.message).toContain("takes no setValue now")
    expect(view.state.value).toBe(60)
  } finally {
    view.unmount()
  }
})

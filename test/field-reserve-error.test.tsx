import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, test } from "vitest"
import { z } from "zod"

import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Form, FormActions, FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"

test("reserveError marks the Field, whose empty line holds only while no FieldError is in it", () => {
  const { container, rerender } = render(
    <Field reserveError>
      <FieldLabel>Name</FieldLabel>
      <Input />
    </Field>,
  )
  const field = container.querySelector<HTMLElement>("[data-slot=field]")!
  expect(field.hasAttribute("data-reserve-error")).toBe(true)
  expect(field.className).toContain("data-reserve-error:not-has-[>[data-slot=field-error]]:after:h-lh")
  rerender(
    <Field>
      <FieldLabel>Name</FieldLabel>
      <Input />
      <FieldError match>Required</FieldError>
    </Field>,
  )
  expect(field.hasAttribute("data-reserve-error")).toBe(false)
})

test("FormField passes reserveError to its Field, and the error replaces the reserved line", async () => {
  const user = userEvent.setup({ delay: null })
  render(
    <Form schema={z.object({ name: z.string().min(1, "Required") })} defaultValues={{ name: "" }} onSubmit={() => {}}>
      <FormField name="name" label="Name" reserveError>
        <Input />
      </FormField>
      <FormActions labels={{ submit: "Save" }} />
    </Form>,
  )
  const field = document.querySelector("[data-slot=field]")!
  expect(field.hasAttribute("data-reserve-error")).toBe(true)
  expect(field.querySelector("[data-slot=field-error]")).toBeNull()
  await user.click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(field.querySelector("[data-slot=field-error]")).not.toBeNull())
})

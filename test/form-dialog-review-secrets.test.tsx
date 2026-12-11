import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { expect, test, vi } from "vitest"
import { z } from "zod"

import { FormField } from "@/components/ui/form"
import { FormDialog, type FormDialogProps, type ReviewStep } from "@/components/ui/form-dialog"
import { Input } from "@/components/ui/input"

const SECRET = "sk-live-4f9a71c2e8d3b6"

const agent = createAgent()

const schema = z.object({ name: z.string().min(1), apiKey: z.string().min(12) })
type Output = z.output<typeof schema>

function KeyDialog({
  reviewStep,
  ...props
}: Partial<FormDialogProps<typeof schema>> & { reviewStep: ReviewStep<Output, z.input<typeof schema>> }) {
  return (
    <FormDialog
      schema={schema}
      defaultValues={{ name: "", apiKey: "" }}
      trigger="Add key"
      title="Add an API key"
      submitLabel="Review"
      cancelLabel="Cancel"
      onSubmit={() => {}}
      reviewStep={reviewStep}
      {...props}
    >
      <FormField name="name" label="Key name">
        <Input />
      </FormField>
      <FormField name="apiKey" label="API key">
        <Input sensitive />
      </FormField>
    </FormDialog>
  )
}

const reviewStep = {
  editLabel: "Edit",
  confirmLabel: "Save key",
  render: (values: Output) => (
    <dl>
      <dt>Name</dt>
      <dd>{values.name}</dd>
      <dt>Key</dt>
      <dd>{values.apiKey}</dd>
    </dl>
  ),
}

const keyField = () => screen.getByLabelText<HTMLInputElement>(/^API key/)

async function fillAndReview(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Add key" }))
  await user.type(screen.getByRole("textbox", { name: "Key name" }), "Deploy")
  await user.type(keyField(), SECRET)
  await user.click(screen.getByRole("button", { name: "Review" }))
  await screen.findByRole("button", { name: "Save key" })
}

test("the review masks a secret, Edit keeps it and confirm submits it", async () => {
  const user = userEvent.setup({ delay: null })
  const onSubmit = vi.fn()
  const renderReview = vi.fn(reviewStep.render)
  render(<KeyDialog reviewStep={{ ...reviewStep, render: renderReview }} onSubmit={onSubmit} />)
  await fillAndReview(user)

  expect(renderReview.mock.lastCall?.[0]).toEqual({ name: "Deploy", apiKey: "••••••••" })
  expect(screen.getByText("••••••••")).toBeTruthy()
  const fields = document.querySelector<HTMLElement>('[data-slot="form-dialog-fields"]')!
  expect(fields.hidden).toBe(true)
  expect(fields.hasAttribute("inert")).toBe(true)
  expect(screen.queryByRole("textbox", { name: "Key name" })).toBeNull()

  await user.click(screen.getByRole("button", { name: "Edit" }))
  expect(keyField().value).toBe(SECRET)
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Key name" }).value).toBe("Deploy")

  await user.click(screen.getByRole("button", { name: "Review" }))
  await user.click(await screen.findByRole("button", { name: "Save key" }))
  await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
  expect(onSubmit.mock.lastCall?.[0]).toEqual({ name: "Deploy", apiKey: SECRET })
  for (const [values] of renderReview.mock.calls) expect(JSON.stringify(values)).not.toContain(SECRET)
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
})

test("maskedValue replaces the marker", async () => {
  const user = userEvent.setup({ delay: null })
  render(<KeyDialog reviewStep={{ ...reviewStep, maskedValue: "(set)" }} />)
  await fillAndReview(user)
  expect(screen.getByText("(set)")).toBeTruthy()
})

test("closing from the review empties the secret", async () => {
  const user = userEvent.setup({ delay: null })
  render(<KeyDialog reviewStep={reviewStep} />)
  await fillAndReview(user)
  await user.click(screen.getByRole("button", { name: "Cancel" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  await user.click(screen.getByRole("button", { name: "Add key" }))
  expect(keyField().value).toBe("")

  await user.type(keyField(), SECRET)
  await user.type(screen.getByRole("textbox", { name: "Key name" }), "Deploy")
  await user.click(screen.getByRole("button", { name: "Review" }))
  await screen.findByRole("button", { name: "Save key" })
  await user.keyboard("{Escape}")
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  await user.click(screen.getByRole("button", { name: "Add key" }))
  expect(keyField().value).toBe("")
})

test("a server error on confirm keeps the secret for the next try", async () => {
  const user = userEvent.setup({ delay: null })
  const onSubmit = vi.fn().mockRejectedValueOnce({ fieldErrors: { name: "Taken." } })
  render(<KeyDialog reviewStep={reviewStep} onSubmit={onSubmit} />)
  await fillAndReview(user)
  await user.click(screen.getByRole("button", { name: "Save key" }))
  expect(await screen.findByText("Taken.")).toBeTruthy()
  expect(keyField().value).toBe(SECRET)
  await user.click(screen.getByRole("button", { name: "Review" }))
  await user.click(await screen.findByRole("button", { name: "Save key" }))
  await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2))
  expect(onSubmit.mock.lastCall?.[0]).toEqual({ name: "Deploy", apiKey: SECRET })
})

test("an agent reviews and confirms; the hidden fields leave its snapshot", async () => {
  const onSubmit = vi.fn()
  render(<KeyDialog reviewStep={reviewStep} onSubmit={onSubmit} />)
  const opened = await agent.act({ steps: [{ ref: "Add key", action: "press" }] })
  expect(opened.ok, opened.error?.message).toBe(true)
  const filled = await agent.act({
    steps: [
      { ref: "Key name", action: "setValue", args: ["Deploy"] },
      { ref: "API key", action: "setValue", args: [SECRET] },
      { ref: "Review", action: "press" },
    ],
  })
  expect(filled.ok, filled.error?.message).toBe(true)
  await screen.findByRole("button", { name: "Save key" })
  const labels = agent
    .snapshot()
    .filter((entry) => !entry.offPage)
    .map((entry) => entry.label)
  expect(labels).not.toContain("Key name")
  expect(labels).not.toContain("API key")
  expect(JSON.stringify(agent.snapshot())).not.toContain(SECRET)

  const confirmed = await agent.act({ steps: [{ ref: "Save key", action: "press" }] })
  expect(confirmed.ok, confirmed.error?.message).toBe(true)
  await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
  expect(onSubmit.mock.lastCall?.[0]).toEqual({ name: "Deploy", apiKey: SECRET })
})

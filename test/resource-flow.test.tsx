import en from "@eskais/app-sdk/locales/en.json"
import { defineConsent, defineFlow, withConsents, type ConsentRecord } from "@eskais/app-sdk/features"
import { defineLocale, memoryRouter, msg } from "@eskais/app-sdk"
import { memoryPreferences, type PreferencesStore } from "@eskais/app-sdk/settings"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { ConsentField } from "@/components/ui/resource-consent"
import { ResourceFlow } from "@/components/ui/resource-flow"
import { Form, FormActions, FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { NavDialogs } from "@/components/ui/nav-dialogs"
import { parseActionRefusal } from "@/lib/action-refusal"

import { axeViolations } from "./axe"

afterEach(cleanup)

const agent = createAgent()

const locale = defineLocale("en", {
  base: en,
  messages: {
    customers: { emailTaken: "This email is already registered." },
    flows: { customer: { steps: { details: "Details", company: "Company", terms: "Terms" } } },
  },
})

const terms = defineConsent({ document: "terms", version: "2026-11", href: "/legal/terms", title: "terms of service" })

const customer = z.object({
  kind: z.enum(["person", "company"]),
  name: z.string().min(2),
  email: z.email(),
  taxId: z.string().min(3).optional(),
})

type NewCustomer = z.infer<typeof customer> & { terms?: ConsentRecord | null }

function customerFlow(store: PreferencesStore, onComplete = vi.fn((_values: NewCustomer) => Promise.resolve())) {
  const flow = defineFlow<NewCustomer>({
    id: "customer",
    schema: customer,
    persist: store,
    initial: { kind: "person", name: "", email: "" },
    steps: [
      {
        id: "details",
        fields: ["kind", "name", "email"],
        guard: (values) =>
          values.email === "taken@example.com" ? { allowed: false, reason: msg("customers.emailTaken") } : true,
      },
      { id: "company", fields: ["taxId"], skip: (values) => values.kind !== "company" },
      { id: "terms", consents: [terms] },
    ],
    run: onComplete,
  })
  return { flow, onComplete }
}

const fields = {
  details: (
    <>
      <FormField name="name" label="Name">
        <Input />
      </FormField>
      <FormField name="email" label="Email">
        <Input type="email" />
      </FormField>
    </>
  ),
  company: (
    <FormField name="taxId" label="Tax id">
      <Input />
    </FormField>
  ),
}

function Layer({ children }: { children: ReactNode }) {
  return (
    <DataLayer client={new QueryClient()} router={memoryRouter("/customers/new")} locale={locale}>
      {children}
      <NavDialogs />
    </DataLayer>
  )
}

function renderFlow(store: PreferencesStore = memoryPreferences()) {
  const made = customerFlow(store)
  const view = render(
    <Layer>
      <ResourceFlow flow={made.flow} label="New customer" steps={fields} completed={<p>Customer created</p>} />
    </Layer>,
  )
  return { ...made, view }
}

describe("ResourceFlow", () => {
  test("checks one step at a time, shows a guard's refusal, keeps values going back and needs the consent", async () => {
    const user = userEvent.setup({ delay: null })
    const { onComplete, view } = renderFlow()
    const progress = screen.getByRole("list", { name: "Step 1 of 2" })
    expect(
      within(progress)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["1Details", "2Terms"])

    await user.click(screen.getByRole("button", { name: "Next" }))
    expect(await screen.findAllByText("This field is required.")).toHaveLength(2)

    await user.type(screen.getByRole("textbox", { name: "Name" }), "Eva")
    await user.type(screen.getByRole("textbox", { name: "Email" }), "taken@example.com")
    await user.click(screen.getByRole("button", { name: "Next" }))
    expect(await screen.findByText("This email is already registered.")).toBeTruthy()

    await user.clear(screen.getByRole("textbox", { name: "Email" }))
    await user.type(screen.getByRole("textbox", { name: "Email" }), "eva@example.com")
    await user.click(screen.getByRole("button", { name: "Next" }))
    expect(await screen.findByRole("heading", { name: "Terms" })).toBeTruthy()

    await user.click(screen.getByRole("button", { name: "Back" }))
    expect((screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Eva")
    await user.click(screen.getByRole("button", { name: "Next" }))

    await user.click(await screen.findByRole("button", { name: "Finish" }))
    expect(await screen.findByText("Accept the terms of service to continue.")).toBeTruthy()
    const link = screen.getByRole("link", { name: /terms of service/u })
    expect(link.getAttribute("href")).toBe("/legal/terms")
    const box = screen.getByRole("checkbox", { name: /I accept the terms of service/u })
    expect(box.getAttribute("data-consent-version")).toBe("2026-11")
    expect(await axeViolations(view.container)).toEqual([])

    await user.click(box)
    await user.click(screen.getByRole("button", { name: "Finish" }))
    expect(await screen.findByText("Customer created")).toBeTruthy()
    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Eva",
        email: "eva@example.com",
        terms: expect.objectContaining({ document: "terms", version: "2026-11", acceptedAt: expect.any(String) }),
      }),
      expect.anything(),
    )
  })

  test("a company gets the step a person skips", async () => {
    const user = userEvent.setup({ delay: null })
    renderFlow()
    const { flow } = customerFlow(memoryPreferences())
    expect(flow.options.steps).toHaveLength(3)
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Acme")
    await user.type(screen.getByRole("textbox", { name: "Email" }), "hi@acme.test")
    await user.click(screen.getByRole("button", { name: "Next" }))
    expect(await screen.findByRole("heading", { name: "Terms" })).toBeTruthy()
    expect(screen.queryByRole("textbox", { name: "Tax id" })).toBeNull()
  })

  test("a reload resumes the step and the values, with a way to start over", async () => {
    const user = userEvent.setup({ delay: null })
    const store = memoryPreferences()
    const first = renderFlow(store)
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Eva")
    await user.type(screen.getByRole("textbox", { name: "Email" }), "eva@example.com")
    await user.click(screen.getByRole("button", { name: "Next" }))
    await screen.findByRole("heading", { name: "Terms" })
    first.view.unmount()

    renderFlow(store)
    expect(await screen.findByText(/You're continuing what you started on/u)).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Terms" })).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Back" }))
    expect((screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Eva")
    await user.click(screen.getByRole("button", { name: "Start over" }))
    await waitFor(() => expect((screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe(""))
  })

  test("agents move the flow, and a refusal fails their step with the reason", async () => {
    const user = userEvent.setup({ delay: null })
    renderFlow()
    const back = await agent.act({ steps: [{ ref: "New customer", action: "back" }] })
    expect(back.ok).toBe(false)
    expect(parseActionRefusal(back.error)).toMatchObject({ action: "back", kind: "unavailable" })
    expect(back.error?.message).toContain("back isn't available: this is the first step.")

    const invalid = await agent.act({ steps: [{ ref: "New customer", action: "next" }] })
    expect(invalid.ok).toBe(false)
    expect(invalid.error?.message).toContain("next isn't available: name:")

    await user.type(screen.getByRole("textbox", { name: "Name" }), "Ana")
    await user.type(screen.getByRole("textbox", { name: "Email" }), "taken@example.com")
    const refused = await agent.act({ steps: [{ ref: "New customer", action: "next" }] })
    expect(refused.error?.message).toContain("next was refused: This email is already registered.")
    expect(parseActionRefusal(refused.error)).toMatchObject({ action: "next", kind: "refused" })

    const unknown = await agent.act({ steps: [{ ref: "New customer", action: "goTo", args: ["billing"] }] })
    expect(unknown.error?.message).toContain("goTo isn't available: there is no step billing.")

    await user.clear(screen.getByRole("textbox", { name: "Email" }))
    await user.type(screen.getByRole("textbox", { name: "Email" }), "ana@example.com")
    const moved = await agent.act({ steps: [{ ref: "New customer", action: "goTo", args: ["terms"] }] })
    expect(moved.ok).toBe(true)
    expect(await screen.findByRole("heading", { name: "Terms" })).toBeTruthy()
    const unchecked = await agent.act({ steps: [{ ref: "New customer", action: "complete" }] })
    expect(unchecked.error?.message).toContain("Accept the terms of service to continue")
  })
})

describe("ConsentField", () => {
  test("submits the record of the version it shows, and refuses to submit unchecked", async () => {
    const user = userEvent.setup({ delay: null })
    const submit = vi.fn()
    render(
      <Layer>
        <Form
          schema={withConsents(z.object({ email: z.email() }), [terms])}
          defaultValues={{ email: "eva@example.com" }}
          onSubmit={submit}
          label="Sign up"
        >
          <ConsentField consent={terms} showVersion />
          <FormActions labels={{ submit: "Create account" }} />
        </Form>
      </Layer>,
    )
    expect(screen.getByText("Version 2026-11")).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Create account" }))
    expect(await screen.findByText("Accept the terms of service to continue.")).toBeTruthy()
    expect(submit).not.toHaveBeenCalled()
    await user.click(screen.getByRole("checkbox", { name: /I accept the terms of service/u }))
    await user.click(screen.getByRole("button", { name: "Create account" }))
    await waitFor(() => expect(submit).toHaveBeenCalled())
    expect(submit.mock.calls[0]?.[0]).toMatchObject({
      email: "eva@example.com",
      terms: { document: "terms", version: "2026-11" },
    })
  })
})

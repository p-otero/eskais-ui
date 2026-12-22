import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"
import {
  createSession,
  defineAction,
  defineApp,
  defineLocale,
  defineResource,
  memoryRouter,
  memoryService,
  TextFormat,
  type Locale,
} from "@eskais/app-sdk"
import { openApiDocument } from "@eskais/app-sdk/openapi"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { data, text } from "@/components/ui/fields"
import { ActionForm } from "@/components/ui/resource-action-form"
import { ResourceForm } from "@/components/ui/resource-form"

afterEach(cleanup)

const english = defineLocale("en", { base: en })
const spanish = defineLocale("es", { base: es })
const session = createSession({ user: { id: "ana", name: "Ana" } })

function Layer({ children, locale = english }: { children: ReactNode; locale?: Locale }) {
  return (
    <DataLayer client={new QueryClient()} router={memoryRouter("/")} user={session.user} locale={locale}>
      {children}
    </DataLayer>
  )
}

const repeated = "password" as const
type Repeats = typeof repeated | { readonly field: typeof repeated; readonly message: string }

function accountsWith(matches: Repeats, required = false) {
  const service = memoryService(z.object({ id: z.number(), email: z.string(), password: z.string() }), { rows: [] })
  const accounts = defineResource("matched-accounts", {
    one: "Account",
    other: "Accounts",
    service,
    title: (row) => row.email,
    fields: {
      id: data(z.number()),
      email: text({ label: "Email", required: true }),
      password: text({ label: "Password", format: TextFormat.password, required: true }),
      again: text({ label: "Repeat it", format: TextFormat.password, matches, required }),
    },
  })
  return { accounts, service }
}

const type = (label: RegExp, value: string) => {
  const input = screen.getByLabelText(label)
  fireEvent.input(input, { target: { value } })
  fireEvent.blur(input)
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }))
const mismatch = "The two values don't match."

describe("a value typed twice", () => {
  test.each([false, true])(
    "is compared as it's left and on submit, and never sent (required: %s)",
    async (required) => {
      const { accounts, service } = accountsWith(repeated, required)
      render(
        <Layer>
          <ResourceForm resource={accounts} draft={false} />
        </Layer>,
      )
      type(/^Email/u, "ana@example.test")
      type(/^Password/u, "secret-1")
      type(/^Repeat it/u, "secret-2")
      expect(await screen.findByText(mismatch)).toBeTruthy()
      press("Create account")
      await waitFor(() => expect(screen.getByLabelText(/^Repeat it/u).getAttribute("aria-invalid")).toBe("true"))
      expect(service.rows()).toEqual([])
      type(/^Repeat it/u, "secret-1")
      await waitFor(() => expect(screen.queryByText(mismatch)).toBeNull())
      press("Create account")
      await waitFor(() => expect(service.rows()).toHaveLength(1))
      expect(service.rows()[0]).toEqual({ id: 1, email: "ana@example.test", password: "secret-1" })
    },
  )

  test("left empty doesn't save the other", async () => {
    const { accounts, service } = accountsWith(repeated)
    render(
      <Layer>
        <ResourceForm resource={accounts} draft={false} />
      </Layer>,
    )
    type(/^Email/u, "ana@example.test")
    type(/^Password/u, "secret-1")
    press("Create account")
    expect(await screen.findByText(mismatch)).toBeTruthy()
    expect(service.rows()).toEqual([])
  })

  test("says the catalog's word in the app's language, or its own", async () => {
    render(
      <Layer locale={spanish}>
        <ResourceForm resource={accountsWith(repeated).accounts} draft={false} />
      </Layer>,
    )
    type(/^Password/u, "secret-1")
    type(/^Repeat it/u, "secret-2")
    expect(await screen.findByText("Los dos valores no coinciden.")).toBeTruthy()
    cleanup()
    const own = { field: repeated, message: "Type the same password." }
    render(
      <Layer>
        <ResourceForm resource={accountsWith(own).accounts} draft={false} />
      </Layer>,
    )
    type(/^Password/u, "secret-1")
    type(/^Repeat it/u, "secret-2")
    expect(await screen.findByText("Type the same password.")).toBeTruthy()
  })

  test("is in no column, record or contract", () => {
    const { accounts } = accountsWith(repeated, true)
    expect(accounts.recordColumns().map((column) => column.key)).toEqual(["email"])
    expect(accounts.properties().map((property) => property.key)).toEqual(["id", "email", "password"])
    expect(JSON.stringify(openApiDocument(defineApp({ resources: [accounts] })))).not.toContain('"again"')
  })

  test.each([false, true])("works in an action's form, whose run never gets it (required: %s)", async (required) => {
    const sent: unknown[] = []
    const change = defineAction({
      id: "account.password",
      label: "Change",
      input: {
        password: text({ label: "Password", format: TextFormat.password, required: true }),
        again: text({ label: "Repeat it", format: TextFormat.password, matches: "password", required }),
      },
      run: (input) => {
        sent.push(input)
        return Promise.resolve()
      },
    })
    render(
      <Layer>
        <ActionForm action={change} />
      </Layer>,
    )
    await screen.findByLabelText(/^Password/u)
    type(/^Password/u, "secret-1")
    type(/^Repeat it/u, "secret-2")
    press("Change")
    expect(await screen.findByText(mismatch)).toBeTruthy()
    expect(sent).toEqual([])
    type(/^Repeat it/u, "secret-1")
    press("Change")
    await waitFor(() => expect(sent).toEqual([{ password: "secret-1" }]))
    expect(await change.parseInput({ password: "secret-1", again: "secret-1" })).toEqual({ password: "secret-1" })
  })
})

import { defineAction, defineApp, defineResource, memoryService, type StandardSchema } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, test, vi } from "vitest"
import { z } from "zod"
import * as zm from "zod/mini"

import { ActionForm, ActionFormDialog } from "@/components/ui/resource-action-form"
import { data, number, text } from "@/components/ui/fields"

afterEach(cleanup)

const companySchema = z.object({ id: z.number(), terms: z.number() })
type Company = z.infer<typeof companySchema>
const row: Company = { id: 1, terms: 14 }
const companies = defineResource("companies", {
  one: "Company",
  other: "Companies",
  service: memoryService<Company, number>(companySchema, { rows: [row] }),
  title: (company) => String(company.id),
  fields: {
    id: data(z.number()),
    terms: number({ required: true }),
  },
})

const trimmed = (value: string) => value.slice(1)

// Spec: each run takes one more letter off, so a value transformed twice shows.
const schemas: [string, StandardSchema<unknown, string>][] = [
  ["zod", z.pipe(z.string(), z.transform(trimmed))],
  ["zod/mini", zm.pipe(zm.string(), zm.transform(trimmed))],
]

function saveWith(schema: StandardSchema<unknown, string>) {
  const sent = vi.fn((_input: { terms: string }) => Promise.resolve())
  const save = defineAction(companies, {
    id: "companies.terms",
    label: "Save terms",
    input: { terms: text({ label: "Payment terms", required: true, schema }) },
    run: (_row, given) => sent(given),
  })
  return { save, sent }
}

function Layer({ children }: { children: React.ReactNode }) {
  return (
    <DataLayer app={defineApp({ resources: [companies] })} user={{ id: 1 }} client={new QueryClient()}>
      {children}
    </DataLayer>
  )
}

async function write(scope: HTMLElement, terms: string) {
  await userEvent.setup({ delay: null }).type(within(scope).getByRole("textbox", { name: "Payment terms" }), terms)
}

test.each(schemas)("an ActionForm parses a %s field with a transform once", async (_name, schema) => {
  const { save, sent } = saveWith(schema)
  render(
    <Layer>
      <ActionForm action={save} on={row} />
    </Layer>,
  )
  await write(document.body, "##30 days")
  await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "Save terms" }))
  await waitFor(() => {
    expect(sent).toHaveBeenCalledWith({ terms: "#30 days" })
  })
})

test.each(schemas)("an ActionFormDialog parses a %s field with a transform once", async (_name, schema) => {
  const { save, sent } = saveWith(schema)
  render(
    <Layer>
      <ActionFormDialog action={save} on={row} trigger="Terms" />
    </Layer>,
  )
  const user = userEvent.setup({ delay: null })
  await user.click(screen.getByRole("button", { name: "Terms" }))
  const dialog = await screen.findByRole("dialog")
  await write(dialog, "##60 days")
  await user.click(within(dialog).getByRole("button", { name: "Save terms" }))
  await waitFor(() => {
    expect(sent).toHaveBeenCalledWith({ terms: "#60 days" })
  })
})

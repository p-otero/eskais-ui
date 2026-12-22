import { defineAction, defineApp, defineResource, Hidden, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, expect, test } from "vitest"
import { z } from "zod"

import { ActionForm } from "@/components/ui/resource-action-form"
import { data, text } from "@/components/ui/fields"

afterEach(cleanup)

const schema = z.object({ id: z.number(), name: z.string() })
type Company = z.infer<typeof schema>
const row: Company = { id: 1, name: "Larkfield" }
const companies = defineResource("companies", {
  one: "Company",
  other: "Companies",
  service: memoryService<Company, number>(schema, { rows: [row] }),
  title: (company) => company.name,
  fields: {
    id: data(z.number()),
    name: text(),
  },
})

function renderFor(can: () => typeof Hidden | boolean) {
  const save = defineAction(companies, {
    id: "companies.save",
    label: "Save settings",
    input: {
      name: text(),
    },
    can,
    run: () => Promise.resolve(),
  })
  render(
    <DataLayer app={defineApp({ resources: [companies] })} user={{ id: 1 }} client={new QueryClient()}>
      <ActionForm action={save} on={row} defaults={{ name: "Larkfield" }} />
    </DataLayer>,
  )
}

test("an ActionForm whose action is hidden shows its fields read-only, with no button and nothing for agents", () => {
  renderFor(() => Hidden)
  expect(screen.getByRole("textbox", { name: "Name" })).toHaveProperty("readOnly", true)
  expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull()
  expect(
    createAgent({ allow: () => true })
      .snapshot()
      .some((entry) => entry.actions?.includes("submit")),
  ).toBe(false)
})

test("an ActionForm whose action is allowed keeps its fields and its button", () => {
  renderFor(() => true)
  expect(screen.getByRole("textbox", { name: "Name" })).toHaveProperty("readOnly", false)
  expect(screen.getByRole("button", { name: "Save settings" }).getAttribute("aria-disabled")).toBeNull()
})

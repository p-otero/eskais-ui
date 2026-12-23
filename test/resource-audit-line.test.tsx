import { data, defineLocale, defineResource, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { render, screen } from "@testing-library/react"
import { expect, test } from "vitest"
import { z } from "zod"

import { text } from "@/components/ui/fields"
import { ResourceDetail } from "@/components/ui/resource-detail"

const fields = {
  id: data(z.number()),
  name: text({ label: "Name" }),
  updatedAt: data(z.iso.datetime()),
  updatedBy: data(z.string()),
}
const notes = defineResource("notes", {
  one: "Note",
  other: "Notes",
  service: memoryService({
    rows: [{ id: 1, name: "First", updatedAt: "2026-11-02T09:00:00.000Z", updatedBy: "Ana Ruiz" }],
  }),
  title: (row) => row.name,
  fields,
  audit: { updatedAt: "updatedAt", updatedBy: "updatedBy" },
})
const english = defineLocale("en", { timeZone: "UTC" })

test("the audit line reads its instants as dates, though nobody else sees those fields", async () => {
  render(
    <DataLayer user={null} locale={english}>
      <ResourceDetail resource={notes} id={1} />
    </DataLayer>,
  )
  const updated = await screen.findByText("Updated")
  expect(updated.nextElementSibling?.textContent).toMatch(/^Nov 2, 2026, \d{1,2}:00/)
  expect(screen.getByText("Ana Ruiz")).toBeDefined()
})

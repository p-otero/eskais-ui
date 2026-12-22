import { createSession, defineResource, Hidden, memoryService } from "@eskais/app-sdk"
import { defineExport, ExportFormat, ExportOutcomeKind } from "@eskais/app-sdk/files"
import { QueryClient } from "@tanstack/react-query"
import { relationContext } from "@eskais/app-sdk/blocks/react"
import { cleanup, render, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { ResourceDetail } from "@/components/ui/resource-detail"
import { data, group, lines, text } from "@/components/ui/fields"
import { agentExport } from "@/components/ui/resource-export"
import { ResourceTable } from "@/components/ui/resource-table"

import { Brings, clerk, manager, PermissionLayer, relatedShop, type Person } from "./fixtures/related-permission"

afterEach(cleanup)

const page = () => document.body.innerHTML
const email = "secret@lince.example"
const country = "secret country"
const hides = (): Hidden => Hidden

describe.each(Object.values(Brings))(
  "a column through a relation follows the related field's `can` (the row brings the %s)",
  (brings) => {
    const surfaces = {
      "the table": () => <ResourceTable resource={relatedShop(brings)} />,
      "the record's page": () => <ResourceDetail resource={relatedShop(brings)} id={1} />,
    }
    test.each(Object.entries(surfaces))("%s", async (_name, surface) => {
      render(<PermissionLayer person={manager}>{surface()}</PermissionLayer>)
      await waitFor(() => expect(page()).toContain(email))
      await waitFor(() => expect(page()).toContain(country))
      cleanup()
      render(<PermissionLayer person={clerk}>{surface()}</PermissionLayer>)
      await waitFor(() => expect(page()).toContain("Lince"))
      expect(page()).not.toMatch(/secret|Email|Country/u)
    })

    test.each([ExportFormat.csv, ExportFormat.json])("a %s export, also one that names the columns", async (format) => {
      const orders = relatedShop(brings)
      const fileOf = async (person: Person, columns?: string[]) => {
        const session = createSession({ user: person })
        const file = defineExport(orders, { formats: [format], ...(columns ? { columns } : {}) })
        const outcome = await file.run(
          { filter: {}, sort: [] },
          { session, context: relationContext(new QueryClient(), session) },
        )
        return outcome.kind === ExportOutcomeKind.file ? outcome.file.text() : ""
      }
      const named = ["number", "customer.name", "customer.email", "customer.country.name"]
      for (const columns of [undefined, named]) {
        const seen = await fileOf(manager, columns)
        expect(seen).toContain(email)
        expect(seen).toContain(country)
        const unseen = await fileOf(clerk, columns)
        expect(unseen).toContain("Lince")
        expect(unseen).not.toMatch(/secret|Email|Country/u)
      }
    })
  },
)

test("an export of a group or lines leaves out the child the person doesn't see", async () => {
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:boxes" }))
  const boxes = defineResource("hidden-children", {
    one: "Box",
    other: "Boxes",
    service: memoryService(
      z.object({
        id: z.number(),
        place: z.object({ city: z.string(), door: z.string() }),
        parts: z.array(z.object({ id: z.number(), part: z.string(), price: z.string() })),
      }),
      {
        rows: [{ id: 1, place: { city: "Lugo", door: "secret" }, parts: [{ id: 1, part: "Lid", price: "secret" }] }],
      },
    ),
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      place: group({ city: text(), door: text({ can: hides }) }),
      parts: lines({ id: data(z.number()), part: text(), price: text({ can: hides }) }),
    },
  })
  const session = createSession({ user: clerk })
  for (const format of [ExportFormat.csv, ExportFormat.json]) {
    const file = defineExport(boxes, { formats: [format] })
    const query = { filter: {}, sort: [] }
    const [made, asked] = await Promise.all([file.run(query, { session }), agentExport(file, query, { session }, "en")])
    const written = made.kind === ExportOutcomeKind.file ? await made.file.text() : ""
    for (const content of [written, "content" in asked ? asked.content : ""]) {
      expect(content).toContain("Lugo")
      expect(content).toContain("Lid")
      expect(content).not.toMatch(/secret|door|price/u)
    }
  }
  vi.unstubAllGlobals()
})

import { expect, test } from "vitest"
import { z } from "zod"

import { defineImport, defineResource, memoryService } from "../../src/index.ts"

const Status = { active: "active", inReview: "inReview" } as const
const account = z.object({ id: z.number(), name: z.string(), status: z.enum(Status) })

test("a file takes a choice by its label, as the export writes it, or by its value", async () => {
  const accounts = defineResource<z.infer<typeof account>>()({
    key: "import-label-accounts",
    schema: account,
    service: memoryService(account, { rows: [] }),
  })
  const importer = defineImport(accounts)
  const table = importer.read("Name,Status\nAna,In review\nLuis,active\nMarta,Lost\n")
  const preview = await importer.check(importer.recordsOf(table, importer.match(table.header)))
  expect(preview.valid.map((row) => row.values)).toMatchObject([{ status: "inReview" }, { status: "active" }])
  expect(preview.invalid).toHaveLength(1)
})

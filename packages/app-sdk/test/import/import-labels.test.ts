import { expect, test } from "vitest"
import { z } from "zod"

import { defineImport } from "../../src/entry/files.ts"
import { choiceField, data, defineResource, defineValues, memoryService, textField } from "../../src/index.ts"

const Status = { active: "active", inReview: "inReview" } as const
const account = z.object({ id: z.number(), name: z.string(), status: z.enum(Status) })

test("a file takes a choice by its label, as the export writes it, or by its value", async () => {
  const accounts = defineResource("import-label-accounts", {
    one: "Account",
    other: "Accounts",
    service: memoryService(account, { rows: [] }),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField(),
      status: choiceField(defineValues({ active: "Active", inReview: "In review" }), { required: true }),
    },
  })
  const importer = defineImport(accounts)
  const table = importer.read("Name,Status\nAna,In review\nLuis,active\nMarta,Lost\n")
  const preview = await importer.check(importer.recordsOf(table, importer.match(table.header)))
  expect(preview.valid.map((row) => row.values)).toMatchObject([{ status: "inReview" }, { status: "active" }])
  expect(preview.invalid).toHaveLength(1)
})

import { defineApp } from "@eskais/app-sdk"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createBackend } from "../server/backend"
import { archiveInvoice } from "../src/actions"
import { errors } from "../src/app"
import { invoices, type Invoice } from "../src/resources"
import { createAppTest } from "@eskais/app-sdk/testing"

let app: ReturnType<typeof createAppTest>

beforeEach(() => {
  app = createAppTest(defineApp(), { errors })
  vi.stubGlobal("fetch", createBackend().fetch)
})

afterEach(() => {
  app.dispose()
  vi.unstubAllGlobals()
})

const archive = (row: Invoice) => app.action(archiveInvoice, { on: row })

test("archives a paid invoice, and shows the server's sentence when it can't", async () => {
  const list = app.list(invoices)
  await app.settled()
  const byNumber = (number: string) => list.getState().rows.find((row) => row.number === number)!
  await archive(byNumber("INV-003")).run()
  await app.settled()
  expect(list.getState().rows.map((row) => row.number)).not.toContain("INV-003")

  const open = archive(byNumber("INV-001"))
  expect(await open.run()).toMatchObject({ ok: false })
  expect(open.getState().errorText).toBe("INV-001 is still open: mark it paid before archiving it.")
  expect(list.getState().rows.map((row) => row.number)).toContain("INV-001")
})

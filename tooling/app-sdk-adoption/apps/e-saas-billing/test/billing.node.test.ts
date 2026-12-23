import { defineApp } from "@eskais/app-sdk"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { locale } from "../src/billing/locale"
import { changePlan, currentSubscription, invoices, retryPayment, subscriptions } from "../src/billing/resources"
import { invoiceStatus } from "../src/billing/schemas"
import { createAppTest } from "@eskais/app-sdk/testing"

let backend: Backend
let app: ReturnType<typeof createAppTest>

beforeEach(() => {
  app = createAppTest(defineApp(), { locale })
  backend = createBackend()
  vi.stubGlobal("fetch", backend.fetch)
})

afterEach(() => {
  app.dispose()
  vi.unstubAllGlobals()
})

const post = (path: string, body: unknown) => backend.fetch(path, { method: "POST", body: JSON.stringify(body) })

test("a downgrade over the quota shows the server's reason", async () => {
  await post("/api/subscription/1/change", { plan: "team" })
  await post("/api/members", { name: "Rui Mar", email: "rui@studio.test", role: "member" })
  const subscription = app.record(subscriptions, currentSubscription)
  await app.settled()
  const row = subscription.getState().row!
  const change = app.action(changePlan, { on: row })
  expect(await change.run({ plan: "free" })).toMatchObject({ ok: false })
  expect(change.getState().errorText).toBe("You have 4 members; that plan allows 3.")
  expect(backend.rows("subscription")[0]?.plan).toBe("team")
})

test("a failed payment shows a banner until it's retried", async () => {
  const failed = app.count(invoices, { status: invoiceStatus.values.failed })
  const list = app.list(invoices)
  await app.settled()
  expect(failed.getState().count).toBe(1)
  const row = list.getState().rows.find((invoice) => invoice.number === "INV-0003")!
  await app.action(retryPayment, { on: row }).run()
  await app.settled()
  expect(failed.getState().count).toBe(0)
})

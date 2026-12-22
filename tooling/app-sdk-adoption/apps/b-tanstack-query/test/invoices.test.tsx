import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { App } from "../src/app"
import { syncInterval } from "../src/sync-status"

let backend: Backend

beforeEach(() => {
  backend = createBackend()
  vi.stubGlobal("fetch", backend.fetch)
})

const numbers = async () =>
  within(await screen.findByRole("table", { name: "Invoices" }))
    .getAllByRole("row")
    .map((row) => within(row).getAllByRole("cell")[1]?.textContent)

test("lists the invoices and filters them by status", async () => {
  const user = userEvent.setup()
  render(<App />)
  await waitFor(async () => expect(await numbers()).toHaveLength(6))
  await user.click(screen.getByRole("button", { name: "Paid" }))
  await waitFor(async () => expect(await numbers()).toEqual(["INV-003", "INV-006"]))
  expect(screen.getByRole("button", { name: "Paid" }).getAttribute("aria-pressed")).toBe("true")
})

test("archives a paid invoice, and shows the server's sentence when it can't", async () => {
  const user = userEvent.setup()
  render(<App />)
  await waitFor(async () => expect(await numbers()).toHaveLength(6))
  await user.click(screen.getByRole("button", { name: "Archive INV-003" }))
  await waitFor(async () => expect(await numbers()).not.toContain("INV-003"))
  await user.click(screen.getByRole("button", { name: "Archive INV-001" }))
  expect((await screen.findByRole("alert")).textContent).toBe(
    "INV-001 is still open: mark it paid before archiving it.",
  )
  expect(await numbers()).toContain("INV-001")
})

test("marks the selected invoices paid in one request", async () => {
  const user = userEvent.setup()
  render(<App />)
  await waitFor(async () => expect(await numbers()).toHaveLength(6))
  await user.click(screen.getByRole("checkbox", { name: "Select INV-001" }))
  await user.click(screen.getByRole("checkbox", { name: "Select INV-002" }))
  await user.click(screen.getByRole("button", { name: "Mark 2 paid" }))
  expect((await screen.findByRole("alert")).textContent).toBe("2 invoices paid.")
  const writes = backend.requests.filter((request) => request.line.startsWith("POST"))
  expect(writes).toEqual([{ line: "POST /api/invoices/batch-pay", body: { ids: [1, 2] } }])
  await user.click(screen.getByRole("button", { name: "Paid" }))
  await waitFor(async () => expect(await numbers()).toEqual(["INV-001", "INV-002", "INV-003", "INV-006"]))
  expect(screen.getByRole("button", { name: "Mark 0 paid" })).toHaveProperty("disabled", true)
})

test("polls the sync status", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  render(<App />)
  expect((await screen.findByRole("status")).textContent).toBe("2 invoices waiting to sync")
  backend.setPending(0)
  await act(() => vi.advanceTimersByTimeAsync(syncInterval))
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Everything is synced."))
})

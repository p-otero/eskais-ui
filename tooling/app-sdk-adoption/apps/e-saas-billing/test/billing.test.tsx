import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { App } from "../src/app"

let backend: Backend

beforeEach(() => {
  backend = createBackend()
  vi.stubGlobal("fetch", backend.fetch)
})

function open(path: string) {
  window.history.replaceState(null, "", path)
  return render(<App />)
}

const post = (path: string, body: unknown) => backend.fetch(path, { method: "POST", body: JSON.stringify(body) })

async function choosePlan(user: ReturnType<typeof userEvent.setup>, plan: string) {
  await user.click(await screen.findByRole("button", { name: "Change plan" }))
  const dialog = await screen.findByRole("dialog")
  await user.click(within(dialog).getByRole("radio", { name: plan }))
  await user.click(within(dialog).getByRole("button", { name: "Change plan" }))
  return dialog
}

test("usage shows each quota against the plan", async () => {
  open("/usage")
  const seats = await screen.findByRole("meter", { name: "Seats" })
  expect(seats.getAttribute("aria-valuetext")).toBe("3 of 3")
  expect(screen.getByRole("meter", { name: "Projects" }).getAttribute("aria-valuetext")).toBe("2 of 2")
})

test("a full plan offers no invitation and says why", async () => {
  open("/members")
  expect(await screen.findByText(/no seats left/)).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Invite" })).toBeNull()
})

test("an upgrade raises the quotas and lets the owner invite", async () => {
  const user = userEvent.setup()
  open("/plan")
  await choosePlan(user, "Team")
  await waitFor(() => expect(backend.rows("subscription")[0]?.plan).toBe("team"))
  await user.click(screen.getByRole("link", { name: "Members" }))
  expect(await screen.findByRole("button", { name: "Invite" })).toBeTruthy()
  expect(screen.queryByText(/no seats left/)).toBeNull()
})

test("a downgrade over the quota shows the server's reason", async () => {
  const user = userEvent.setup()
  await post("/api/subscription/1/change", { plan: "team" })
  await post("/api/members", { name: "Rui Mar", email: "rui@studio.test", role: "member" })
  open("/plan")
  const dialog = await choosePlan(user, "Free")
  expect(await within(dialog).findByText("You have 4 members; that plan allows 3.")).toBeTruthy()
  expect(backend.rows("subscription")[0]?.plan).toBe("team")
})

test("a failed payment shows a banner until it's retried", async () => {
  const user = userEvent.setup()
  open("/invoices")
  expect(await screen.findByText(/last payment failed/)).toBeTruthy()
  const row = (await screen.findByText("INV-0003")).closest("tr") as HTMLElement
  await user.click(within(row).getByRole("button", { name: /Actions for/ }))
  await user.click(await screen.findByRole("menuitem", { name: "Retry payment" }))
  await waitFor(() => expect(backend.rows("invoices").find((invoice) => invoice.id === 3)?.status).toBe("paid"))
  await waitFor(() => expect(screen.queryByText(/last payment failed/)).toBeNull())
})

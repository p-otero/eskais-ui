import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { App } from "../src/app"

let backend: Backend

const agent = "u1"
const manager = "u2"

beforeEach(() => {
  backend = createBackend()
  vi.stubGlobal("fetch", backend.fetch)
})

function open(path: string, person: string) {
  backend.signIn(person)
  window.history.replaceState(null, "", path)
  return render(<App />)
}

const table = () => screen.findByRole("table")
const rowOf = async (number: string) => (await within(await table()).findByText(number)).closest("tr") as HTMLElement

test("lists the orders with their customer", async () => {
  open("/orders", agent)
  const row = await rowOf("SO-1002")
  expect(within(row).getByText("Acme Corp")).toBeTruthy()
  expect(within(row).getByText("Submitted")).toBeTruthy()
})

test("the approvals screen lists only the orders waiting for one", async () => {
  open("/approvals", agent)
  await rowOf("SO-1001")
  const numbers = within(await table())
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).queryByText(/^SO-/)?.textContent)
  expect(numbers.toSorted()).toEqual(["SO-1001", "SO-1002", "SO-1005"])
})

async function action(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole("button", { name: "More actions" }))
  return within(await screen.findByRole("menu")).getByRole("menuitem", { name: new RegExp(`^${name}`) })
}

test("an agent can't approve a large order and is told why", async () => {
  const user = userEvent.setup()
  open("/orders/2", agent)
  const approve = await action(user, "Approve")
  expect(approve.getAttribute("aria-disabled")).toBe("true")
  expect(document.getElementById(approve.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
    "Orders over €1,000 need a manager.",
  )
})

test("an agent approves a small order", async () => {
  const user = userEvent.setup()
  open("/orders/1", agent)
  await user.click(await action(user, "Approve"))
  await waitFor(() => expect(backend.rows("orders").find((row) => row.id === 1)?.status).toBe("approved"))
})

test("a manager rejects an order with a reason", async () => {
  const user = userEvent.setup()
  open("/orders/5", manager)
  await user.click(await action(user, "Reject"))
  const dialog = await screen.findByRole("dialog")
  await user.type(within(dialog).getByRole("textbox", { name: "Reason" }), "Over the customer's credit")
  await user.click(within(dialog).getByRole("button", { name: "Reject" }))
  await waitFor(() =>
    expect(backend.rows("orders").find((row) => row.id === 5)).toMatchObject({
      status: "rejected",
      reason: "Over the customer's credit",
    }),
  )
})

test("an order over €10,000 needs two managers", async () => {
  const user = userEvent.setup()
  const view = open("/orders/5", manager)
  await user.click(await action(user, "Approve"))
  await waitFor(() => expect(backend.rows("orders").find((row) => row.id === 5)?.approvedBy).toEqual(["u2"]))
  expect(backend.rows("orders").find((row) => row.id === 5)?.status).toBe("submitted")
  view.unmount()

  open("/orders/5", "u3")
  await user.click(await action(user, "Approve"))
  await waitFor(() => expect(backend.rows("orders").find((row) => row.id === 5)?.status).toBe("approved"))
  expect(backend.rows("orders").find((row) => row.id === 5)?.approvedBy).toEqual(["u2", "u3"])
})

test("a manager can't approve the same order twice", async () => {
  const user = userEvent.setup()
  await backend.fetch("/api/orders/5", { method: "PATCH", body: JSON.stringify({ approvedBy: ["u2"] }) })
  open("/orders/5", manager)
  const approve = await action(user, "Approve")
  expect(approve.getAttribute("aria-disabled")).toBe("true")
})

test("the approvals screen marks the orders waiting over two days", async () => {
  open("/approvals", agent)
  await rowOf("SO-1002")
  const rowNow = (number: string) => within(screen.getByRole("table")).getByText(number).closest("tr") as HTMLElement
  await waitFor(() => expect(within(rowNow("SO-1002")).getByText("Overdue")).toBeTruthy())
  expect(within(rowNow("SO-1001")).queryByText("Overdue")).toBeNull()
})

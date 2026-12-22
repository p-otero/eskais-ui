import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { App } from "../src/app"

let backend: Backend

beforeEach(() => {
  backend = createBackend()
  vi.stubGlobal("fetch", backend.fetch)
  window.history.replaceState(null, "", "/")
})

const list = () => screen.findByRole("list", { name: "Tickets" })
const titles = async () =>
  within(await list())
    .getAllByRole("checkbox")
    .map((box) => box.closest("label")?.textContent)

test("reads the filters from the address and asks the server for them", async () => {
  window.history.replaceState(null, "", "/?status=open&q=printer")
  render(<App />)
  await waitFor(async () => expect(await titles()).toEqual(["Printer jam", "Printer prints blank pages"]))
  expect(screen.getByRole("combobox", { name: "Status" })).toHaveProperty("value", "open")
  expect(screen.getByRole("searchbox", { name: "Search" })).toHaveProperty("value", "printer")
  expect(backend.requests.filter((line) => line.startsWith("GET /api/tickets?")).at(-1)).toContain("q=printer")
})

test("writes each filter to the address, in the order the person sets them", async () => {
  const user = userEvent.setup()
  render(<App />)
  await list()
  await user.selectOptions(screen.getByRole("combobox", { name: "Status" }), "resolved")
  await waitFor(() => expect(window.location.search).toBe("?status=resolved"))
  await user.type(screen.getByRole("searchbox", { name: "Search" }), "mouse")
  await waitFor(() => expect(window.location.search).toBe("?status=resolved&q=mouse"))
  await waitFor(async () => expect(await titles()).toEqual(["Mouse cursor jumps"]))
})

test("pages through the list and keeps the page in the address", async () => {
  const user = userEvent.setup()
  render(<App />)
  await waitFor(async () => expect(await titles()).toHaveLength(5))
  expect(screen.getByText("Page 1 of 3")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Next" }))
  await waitFor(() => expect(window.location.search).toBe("?page=2"))
  await waitFor(async () => expect((await titles())[0]).toBe("Printer offline on floor 3"))
  expect(screen.getByText("Page 2 of 3")).toBeTruthy()
})

test("shows the server's own sentences when a create fails", async () => {
  const user = userEvent.setup()
  render(<App />)
  await list()
  const form = screen.getByRole("form", { name: "New ticket" })
  await user.type(within(form).getByRole("textbox", { name: "Title" }), "ab")
  await user.click(within(form).getByRole("button", { name: "Create ticket" }))
  expect(await within(form).findByText("Title must be at least 3 characters.")).toBeTruthy()
  await user.clear(within(form).getByRole("textbox", { name: "Title" }))
  await user.type(within(form).getByRole("textbox", { name: "Title" }), "Printer jam")
  await user.click(within(form).getByRole("button", { name: "Create ticket" }))
  expect((await within(form).findByRole("alert")).textContent).toBe('A ticket titled "Printer jam" already exists.')
})

test("creates a ticket and shows it in the list", async () => {
  const user = userEvent.setup()
  render(<App />)
  await list()
  const form = screen.getByRole("form", { name: "New ticket" })
  await user.type(within(form).getByRole("textbox", { name: "Title" }), "Projector flickers")
  await user.selectOptions(within(form).getByRole("combobox", { name: "Priority" }), "high")
  await user.click(within(form).getByRole("button", { name: "Create ticket" }))
  await waitFor(async () => expect((await titles())[0]).toBe("Projector flickers"))
  expect(backend.tickets()[0]).toMatchObject({ title: "Projector flickers", priority: "high" })
})

test("marks a ticket resolved at once, and puts it back with the server's reason when it fails", async () => {
  const user = userEvent.setup()
  render(<App />)
  await list()
  const jam = screen.getByRole("checkbox", { name: "Printer jam" })
  const release = backend.hold()
  await user.click(jam)
  expect(screen.getByRole("checkbox", { name: "Printer jam" })).toHaveProperty("checked", true)
  release()
  await waitFor(() => expect(backend.tickets()[0]?.resolved).toBe(true))

  await user.click(screen.getByRole("checkbox", { name: "VPN drops at noon" }))
  expect((await screen.findByRole("alert")).textContent).toBe("Ticket #4 is locked by its assignee.")
  expect(screen.getByRole("checkbox", { name: "VPN drops at noon" })).toHaveProperty("checked", false)
})

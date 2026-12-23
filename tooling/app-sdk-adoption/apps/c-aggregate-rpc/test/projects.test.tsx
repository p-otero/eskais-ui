import { readFileSync } from "node:fs"
import { join } from "node:path"

import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { App } from "../src/app"

let backend: Backend

beforeEach(async () => {
  backend = createBackend()
  vi.stubGlobal("fetch", backend.fetch)
  vi.resetModules()
})

async function freshApp() {
  const { App: Fresh } = (await import("../src/app")) as { App: typeof App }
  return Fresh
}

const card = async (name: string) =>
  within(await screen.findByRole("list", { name: "Projects" }))
    .getByRole("heading", { name })
    .closest("li") as HTMLElement

function firstPaint(system: "light" | "dark") {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: system === "dark" && query.includes("dark"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  const html = readFileSync(join(import.meta.dirname, "..", "index.html"), "utf8")
  const script = /<script id="first-paint">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? ""
  new Function(script)()
}

test("reads the whole state once, and a refresh with nothing new keeps it with a 304", async () => {
  const user = userEvent.setup()
  const Fresh = await freshApp()
  render(<Fresh />)
  expect(await card("Atlas")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Refresh" }))
  await waitFor(() => expect(backend.requests.filter((request) => request.line === "GET /api/state")).toHaveLength(2))
  expect(backend.requests.at(-1)).toMatchObject({ ifNoneMatch: '"v1"', status: 304 })
  expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual([
    "Atlas",
    "Beacon",
    "Comet",
  ])
})

test("shows the server's sentence when a call is refused, and the new state when it runs", async () => {
  const user = userEvent.setup()
  const Fresh = await freshApp()
  render(<Fresh />)
  await user.click(within(await card("Atlas")).getByRole("button", { name: "Archive Atlas" }))
  expect((await screen.findByRole("alert")).textContent).toBe("Atlas has 4 open tasks: close them first.")
  await user.click(within(await card("Beacon")).getByRole("button", { name: "Archive Beacon" }))
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Beacon" })).toBeNull())
  expect(screen.queryByRole("alert")).toBeNull()
  expect(backend.requests.filter((request) => request.line === "POST /api/rpc/archiveProject")).toHaveLength(2)
})

test("keeps an unsent update through a reload, and forgets it once posted", async () => {
  const user = userEvent.setup()
  const Fresh = await freshApp()
  const first = render(<Fresh />)
  await user.type(within(await card("Comet")).getByRole("textbox", { name: "Update for Comet" }), "Half done")
  first.unmount()

  vi.resetModules()
  const Reloaded = await freshApp()
  render(<Reloaded />)
  const comet = await card("Comet")
  await waitFor(() =>
    expect(within(comet).getByRole("textbox", { name: "Update for Comet" })).toHaveProperty("value", "Half done"),
  )
  await user.click(within(comet).getByRole("button", { name: "Post update to Comet" }))
  expect(await within(await card("Comet")).findByText("Last update: Half done")).toBeTruthy()
  expect(within(await card("Comet")).getByRole("textbox", { name: "Update for Comet" })).toHaveProperty("value", "")
  expect(Object.keys(window.localStorage).some((key) => window.localStorage.getItem(key)?.includes("Half done"))).toBe(
    false,
  )
})

test("switches to dark mode, and the next visit paints it before the app loads", async () => {
  const user = userEvent.setup()
  firstPaint("light")
  expect(document.documentElement.classList.contains("dark")).toBe(false)
  const Fresh = await freshApp()
  const first = render(<Fresh />)
  await user.click(screen.getByRole("button", { name: "Dark mode" }))
  expect(document.documentElement.classList.contains("dark")).toBe(true)
  expect(screen.getByRole("button", { name: "Dark mode" }).getAttribute("aria-pressed")).toBe("true")
  first.unmount()

  document.documentElement.className = ""
  firstPaint("light")
  expect(document.documentElement.classList.contains("dark")).toBe(true)
  const Reloaded = await freshApp()
  render(<Reloaded />)
  expect(screen.getByRole("button", { name: "Dark mode" }).getAttribute("aria-pressed")).toBe("true")
})

test("follows the system's scheme until a choice is made", () => {
  firstPaint("dark")
  expect(document.documentElement.classList.contains("dark")).toBe(true)
})

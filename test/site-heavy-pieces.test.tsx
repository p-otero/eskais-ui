import { act, render, screen, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { expect, test, vi } from "vitest"

import { HeavyPieces } from "../apps/site/src/landing/heavy-pieces"
import { SnapshotTail } from "@/lib/page-step-agent"

vi.mock("../apps/site/src/examples/markdown-editor", () => ({ default: () => <p>Live editor</p> }))
vi.mock("../apps/site/src/landing/dj-booth-demo", () => ({ default: () => <p>Live booth</p> }))

vi.stubGlobal(
  "IntersectionObserver",
  class {
    observe = vi.fn()
    disconnect = vi.fn()
  },
)

const agent = createAgent()

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

const titleOf = (tile: HTMLElement) => within(tile).getByRole("heading", { level: 3 }).textContent
const isLive = (tile: HTMLElement) => tile.querySelector("[data-slot=deferred]") !== null

test("each piece links to its docs, and a poster stands for the heavy ones until someone runs them", () => {
  render(<HeavyPieces />)
  const tiles = screen.getAllByRole("article")
  for (const tile of tiles)
    expect(within(tile).getAllByRole("link").length, `${titleOf(tile)} links to its docs`).toBeGreaterThan(0)
  expect(tiles.filter(isLive).map(titleOf)).toEqual(["Event calendar", "Node canvas", "JSON editor"])
  const posters = tiles.filter((tile) => !isLive(tile))
  expect(posters.length).toBeGreaterThan(0)
  for (const tile of posters)
    expect(within(tile).getByRole("button", { name: `Run it here: ${titleOf(tile)}` })).toBeTruthy()
  expect(screen.getByRole("link", { name: "Commit history docs" }).getAttribute("href")).toBe(
    "/docs/components/commit-history/",
  )
})

test("an agent runs a piece by the tile's name, and gets the poster back", async () => {
  render(<HeavyPieces />)
  await settle()
  const components = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== SnapshotTail.more)
  for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()

  const run = await agent.act({ steps: [{ ref: "Run it here: Markdown editor", action: "press" }] })
  expect(run.ok, run.error?.message).toBe(true)
  expect(await screen.findByText("Live editor")).toBeTruthy()

  const back = await agent.act({ steps: [{ ref: "Show the poster: Markdown editor", action: "press" }] })
  expect(back.ok, back.error?.message).toBe(true)
  expect(screen.queryByText("Live editor")).toBeNull()
  expect(screen.getByText("Markdown on the left and the editor's live preview of it on the right")).toBeTruthy()
})

test("the DJ booth loads over its poster, on a press and not before", async () => {
  render(<HeavyPieces />)
  await settle()
  const tile = screen.getByRole("article", { name: "DJ booth" })
  expect(tile.querySelector("img")?.getAttribute("loading")).toBe("lazy")
  expect(tile.querySelector("picture > source")?.getAttribute("media")).toBe("(width <= 47.5rem)")
  expect(screen.queryByText("Live booth")).toBeNull()
  const run = await agent.act({ steps: [{ ref: "Run it here: DJ booth", action: "press" }] })
  expect(run.ok, run.error?.message).toBe(true)
  expect(await within(tile).findByText("Live booth")).toBeTruthy()
  expect(tile.querySelector("img")).toBeNull()
})

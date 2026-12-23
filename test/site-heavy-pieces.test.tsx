import { act, render, screen, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { expect, test, vi } from "vitest"

import { HeavyPieces } from "../apps/site/src/landing/heavy-pieces"
import { SnapshotTail } from "@/lib/page-step-agent"

vi.mock("../apps/site/src/examples/terminal", () => ({ default: () => <p>Live terminal</p> }))
vi.mock("../apps/site/src/landing/dj-booth-demo", () => ({ default: () => <p>Live booth</p> }))

const agent = createAgent()

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

test("each heavy piece has a value line, its docs and a poster until someone runs it", () => {
  render(<HeavyPieces />)
  const tiles = screen.getAllByRole("article")
  expect(tiles).toHaveLength(7)
  for (const tile of tiles) {
    const title = within(tile).getByRole("heading", { level: 3 }).textContent
    expect(within(tile).getAllByRole("link").length, `${title} links to its docs`).toBeGreaterThan(0)
    expect(within(tile).getByRole("button", { name: `Run it here: ${title}` })).toBeTruthy()
  }
  expect(screen.getByRole("link", { name: "Commit history docs" }).getAttribute("href")).toBe(
    "/docs/components/commit-history/",
  )
  expect(screen.getByText("Text an agent wrote, every hidden character shown:")).toBeTruthy()
})

test("an agent runs a piece by the tile's name, and gets the poster back", async () => {
  render(<HeavyPieces />)
  await settle()
  const components = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== SnapshotTail.more)
  for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()

  const run = await agent.act({ steps: [{ ref: "Run it here: Terminal", action: "press" }] })
  expect(run.ok, run.error?.message).toBe(true)
  expect(await screen.findByText("Live terminal")).toBeTruthy()

  const back = await agent.act({ steps: [{ ref: "Show the poster: Terminal", action: "press" }] })
  expect(back.ok, back.error?.message).toBe(true)
  expect(screen.queryByText("Live terminal")).toBeNull()
  expect(screen.getByText("A terminal that ran a build and a test run")).toBeTruthy()
})

test("the DJ booth loads over its poster, on a press and not before", async () => {
  render(<HeavyPieces />)
  await settle()
  const tile = screen.getByRole("article", { name: "DJ booth" })
  expect(tile.querySelector("img")?.getAttribute("loading")).toBe("lazy")
  expect(screen.queryByText("Live booth")).toBeNull()
  const run = await agent.act({ steps: [{ ref: "Run it here: DJ booth", action: "press" }] })
  expect(run.ok, run.error?.message).toBe(true)
  expect(await within(tile).findByText("Live booth")).toBeTruthy()
  expect(tile.querySelector("img")).toBeNull()
})

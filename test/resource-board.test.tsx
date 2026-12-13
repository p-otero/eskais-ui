import {
  createSession,
  defineBoard,
  defineResource,
  defineValues,
  memoryRouter,
  memoryService,
  ResourceAction,
  ServiceErrorKind,
  ServiceFailure,
  serviceError,
  type ResourceService,
  type RouterAdapter,
  type Session,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { parseActionRefusal } from "@/lib/action-refusal"
import { ResourceBoard } from "@/components/ui/resource-board"

const agent = createAgent()
afterEach(cleanup)

const Stage = { todo: "todo", doing: "doing", review: "review", done: "done" } as const

const task = z.object({ id: z.number(), title: z.string(), stage: z.enum(Stage), owner: z.string() })
type Task = z.infer<typeof task>

const stages = defineValues(Stage, {
  labels: { todo: "To do", doing: "Doing", review: "Review", done: "Done" },
  tones: { doing: "info", done: "success" },
})

const start: Task[] = [
  { id: 1, title: "Write the brief", stage: "todo", owner: "Ana" },
  { id: 2, title: "Draw the map", stage: "doing", owner: "Ben" },
  { id: 3, title: "Check the sums", stage: "doing", owner: "Ana" },
  { id: 4, title: "Ship the box", stage: "done", owner: "Ben" },
]

function setup(options: { failing?: boolean; wip?: number } = {}) {
  const memory = memoryService<Task, number>(task, { rows: start.map((row) => ({ ...row })) })
  const service: ResourceService<Task, number> = options.failing
    ? {
        ...memory,
        update: () => Promise.reject(new ServiceFailure(serviceError(ServiceErrorKind.server, "The board is down."))),
      }
    : memory
  const tasks = defineResource<Task>()({
    key: "tasks",
    label: { one: "Task", other: "Tasks" },
    schema: task,
    service,
    title: (row) => row.title,
    columns: [{ key: "title" }, { key: "stage", values: stages }, { key: "owner" }],
  })
  const board = defineBoard(tasks, {
    groupBy: "stage",
    card: ["owner"],
    ...(options.wip === undefined ? {} : { wipLimits: { doing: options.wip } }),
    move: { allowed: { done: [] } },
  })
  return { memory, tasks, board }
}

const editor = createSession({ user: { id: 1 }, can: () => true })
const viewer = createSession({
  user: { id: 2 },
  can: (use) => use !== ResourceAction.update || { allowed: false, reason: "Viewers can't change tasks." },
})

function Layer({ children, session, router }: { children: ReactNode; session: Session; router: RouterAdapter }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} session={session}>
      {children}
    </DataLayer>
  )
}

function show(options: { failing?: boolean; wip?: number; session?: Session } = {}) {
  const made = setup(options)
  const router = memoryRouter("/tasks")
  render(
    <Layer session={options.session ?? editor} router={router}>
      <ResourceBoard board={made.board} />
    </Layer>,
  )
  return { ...made, router }
}

const cardsIn = (column: string) =>
  within(screen.getByRole("list", { name: column }))
    .queryAllByRole("listitem")
    .map((card) => within(card).getByText(/the/u).textContent)

const grab = (title: string) => {
  act(() => {
    screen.getByRole("button", { name: `Move ${title}` }).focus()
  })
}

describe("ResourceBoard", () => {
  test("shows a column per value with its cards, their fields and their counts", async () => {
    show()
    expect(await screen.findByText("Write the brief")).toBeTruthy()
    expect(screen.getByRole("region", { name: "Tasks board" })).toBeTruthy()
    expect(cardsIn("Doing")).toEqual(["Draw the map", "Check the sums"])
    expect(cardsIn("Review")).toEqual([])
    expect(within(screen.getByRole("list", { name: "To do" })).getByText("Ana")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Write the brief" }).getAttribute("href")).toBe("/tasks/1")
  })

  test("a card moved with the keyboard is saved at once", async () => {
    const user = userEvent.setup({ delay: null })
    const { memory } = show()
    await screen.findByText("Write the brief")
    grab("Write the brief")
    await user.keyboard(" {ArrowRight} ")
    await waitFor(() => {
      expect(memory.rows()[0]!.stage).toBe("doing")
    })
    expect(cardsIn("Doing")).toContain("Write the brief")
    expect(cardsIn("To do")).toEqual([])
  })

  test("a move that fails is put back", async () => {
    const user = userEvent.setup({ delay: null })
    show({ failing: true })
    await screen.findByText("Write the brief")
    grab("Write the brief")
    await user.keyboard(" {ArrowRight} ")
    await waitFor(() => {
      expect(cardsIn("To do")).toEqual(["Write the brief"])
    })
    expect(cardsIn("Doing")).toEqual(["Draw the map", "Check the sums"])
  })

  test("a full column is skipped, and shows its limit", async () => {
    const user = userEvent.setup({ delay: null })
    const { memory } = show({ wip: 2 })
    await screen.findByText("Write the brief")
    expect(within(screen.getByRole("region", { name: "Tasks board" })).getByText("2/2")).toBeTruthy()
    grab("Write the brief")
    await user.keyboard(" {ArrowRight} ")
    await waitFor(() => {
      expect(memory.rows()[0]!.stage).toBe("review")
    })
  })

  test("a viewer can't pick a card up, and an agent's move is refused with why", async () => {
    const { memory } = show({ session: viewer })
    await screen.findByText("Write the brief")
    const handles = screen.getAllByRole("button", { name: /^Move / })
    expect(handles.every((handle) => handle.getAttribute("aria-disabled") === "true")).toBe(true)
    const result = await agent.act({
      steps: [{ ref: "Tasks cards", action: "move", args: ["Write the brief", "Doing"] }],
    })
    expect(result.ok).toBe(false)
    expect(parseActionRefusal(result.error?.message)).toMatchObject({ action: "move", kind: "unavailable" })
    expect(result.error?.message).toContain("Viewers can't change tasks")
    expect(memory.rows()[0]!.stage).toBe("todo")
  })

  test("agents find the board by name, list a column's cards, move one and open another", async () => {
    const { memory, router } = show()
    await screen.findByText("Write the brief")
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    const entries = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more")
    for (const entry of entries) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
    const labels = entries.map((entry) => entry.label)
    expect(labels).toContain("Tasks cards")
    expect(labels).toContain("Tasks list")
    expect(entries.some((entry) => entry.component === "board-transfer")).toBe(false)

    const listed = await agent.act({ steps: [{ ref: "Tasks cards", action: "cards", args: ["doing"] }] })
    expect(listed.ok, listed.error?.message).toBe(true)
    expect(listed.steps[0]?.result).toEqual([
      { id: "2", title: "Draw the map", column: "Doing" },
      { id: "3", title: "Check the sums", column: "Doing" },
    ])

    const moved = await agent.act({ steps: [{ ref: "Tasks cards", action: "move", args: ["3", "Review"] }] })
    expect(moved.ok, moved.error?.message).toBe(true)
    expect(memory.rows()[2]!.stage).toBe("review")
    await waitFor(() => {
      expect(cardsIn("Review")).toEqual(["Check the sums"])
    })

    const refused = await agent.act({
      steps: [{ ref: "Tasks cards", action: "move", args: ["Ship the box", "To do"] }],
    })
    expect(refused.ok).toBe(false)
    expect(refused.error?.message).toContain("Done")

    const opened = await agent.act({ steps: [{ ref: "Tasks cards", action: "open", args: ["Draw the map"] }] })
    expect(opened.ok, opened.error?.message).toBe(true)
    expect(router.location().pathname).toBe("/tasks/2")
  })

  test("the search and the filters above it narrow the cards, on the view agents use", async () => {
    const user = userEvent.setup({ delay: null })
    show()
    await screen.findByText("Write the brief")
    await user.type(screen.getByRole("searchbox", { name: "Search tasks" }), "map{Enter}")
    await waitFor(() => {
      expect(cardsIn("To do")).toEqual([])
    })
    expect(cardsIn("Doing")).toEqual(["Draw the map"])
    expect(within(screen.getByRole("region", { name: "To do" })).getByText("No tasks")).toBeTruthy()
    const filters = agent.snapshot().find((entry) => entry.label === "Tasks filters")
    const result = await agent.act({ steps: [{ ref: filters!.ref, action: "clearFilters" }] })
    expect(result.ok).toBe(true)
    await waitFor(() => {
      expect(cardsIn("To do")).toEqual(["Write the brief"])
    })
  })

  test("a failed load says so and tries again, and a board past its limit says what it shows", async () => {
    const user = userEvent.setup({ delay: null })
    const { memory, tasks } = setup()
    const list = vi.spyOn(memory, "list")
    list.mockRejectedValue(new ServiceFailure(serviceError(ServiceErrorKind.server, "The board is down.")))
    render(
      <Layer session={editor} router={memoryRouter("/tasks")}>
        <ResourceBoard board={defineBoard(tasks, { groupBy: "stage", limit: 2 })} />
      </Layer>,
    )
    expect(await screen.findByText("Couldn't load tasks")).toBeTruthy()
    list.mockRestore()
    await user.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByText("Write the brief")).toBeTruthy()
    expect(screen.getByText("Showing 1–2")).toBeTruthy()
  })
})

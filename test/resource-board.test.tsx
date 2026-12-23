import {
  defineErrors,
  defineResource,
  defineValues,
  memoryRouter,
  memoryService,
  MoneyUnits,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  type ResourceService,
  type RouterAdapter,
} from "@eskais/app-sdk"
import { defineBoard } from "@eskais/app-sdk/features"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { parseActionRefusal } from "@/lib/action-refusal"
import { ResourceBoard, type ResourceBoardProps } from "@/components/ui/resource-board"
import { ServerDataTableFilterUi } from "@/components/ui/server-data-table"
import { SnapshotTail } from "@/lib/page-step-agent"
import { data, text, choice, money } from "@/components/ui/fields"

const agent = createAgent()
afterEach(cleanup)

const Stage = { todo: "todo", doing: "doing", review: "review", done: "done" } as const

const task = z.object({ id: z.number(), title: z.string(), stage: z.enum(Stage), owner: z.string() })
type Task = z.infer<typeof task>

const stages = defineValues({
  todo: "To do",
  doing: { label: "Doing", tone: "info" },
  review: "Review",
  done: { label: "Done", tone: "success" },
})

const Permission = { tasksUpdate: "tasks.update" } as const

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
  const tasks = defineResource("tasks", {
    one: "Task",
    other: "Tasks",
    service,
    title: (row) => row.title,
    fields: {
      id: data(z.number()),
      title: text(),
      stage: choice(stages, { required: true }),
      owner: text(),
    },
    can: {
      update: ({ has }) => has(Permission.tasksUpdate) || { allowed: false, reason: "Viewers can't change tasks." },
    },
  })
  const board = defineBoard(tasks, {
    groupBy: "stage",
    card: ["owner"],
    ...(options.wip === undefined ? {} : { wipLimits: { doing: options.wip } }),
    move: { allowed: { done: [] } },
  })
  return { memory, tasks, board }
}

const editor = { id: 1, permissions: [Permission.tasksUpdate] }
const viewer = { id: 2 }

const onceErrors = defineErrors({ retry: { attempts: 0 } })

function Layer({ children, user, router }: { children: ReactNode; user: unknown; router: RouterAdapter }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // Spec: a failed load is told at once; the retries' own wait is no part of what these check.
  return (
    <DataLayer client={client} router={router} user={user} errors={onceErrors}>
      {children}
    </DataLayer>
  )
}

type Shown = Pick<ResourceBoardProps<unknown, unknown, unknown>, "filterUi" | "savedViews" | "toolbar">

function show({ shown, ...options }: { failing?: boolean; wip?: number; user?: unknown; shown?: Shown } = {}) {
  const made = setup(options)
  const router = memoryRouter("/tasks")
  render(
    <Layer user={options.user ?? editor} router={router}>
      <ResourceBoard board={made.board} {...shown} />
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
    const { memory } = show({ user: viewer })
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
    const entries = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== SnapshotTail.more)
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

  test("is its columns alone until the app declares filters, saved views or controls of its own", async () => {
    show()
    await screen.findByText("Write the brief")
    expect(screen.queryByRole("search")).toBeNull()
    expect(document.querySelector("[data-slot=resource-board-toolbar]")).toBeNull()
    cleanup()
    show({ shown: { savedViews: true, toolbar: <p>Sprint 12</p> } })
    await screen.findByText("Write the brief")
    expect(screen.queryByRole("search")).toBeNull()
    expect(screen.getByText("Sprint 12")).toBeTruthy()
    expect(document.querySelector("[data-slot=resource-saved-views]")).toBeTruthy()
  })

  test("the search and the filters above it narrow the cards, on the view agents use", async () => {
    const user = userEvent.setup({ delay: null })
    show({ shown: { filterUi: ServerDataTableFilterUi.chips } })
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
      <Layer user={editor} router={memoryRouter("/tasks")}>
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

const move = (...args: unknown[]) => agent.act({ steps: [{ ref: "Deals cards", action: "move", args }] })

const namesIn = (column: string) =>
  within(screen.getByRole("list", { name: column }))
    .queryAllByRole("listitem")
    .map((card) => within(card).getByRole("link").textContent)

async function dropOnLost(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText("Acme")
  grab("Acme")
  await user.keyboard(" {ArrowRight}{ArrowRight} ")
  return screen.findByRole("dialog", { name: "Mark as lost" })
}

describe("a ResourceBoard whose column asks first", () => {
  const deal = z.object({
    id: z.number(),
    name: z.string(),
    stage: z.enum(["open", "won", "lost", "void"]),
    amount: z.number(),
    reason: z.string().optional(),
  })
  type Deal = z.infer<typeof deal>

  function showDeals(options: { refuse?: () => ServiceFailure; limit?: number } = {}) {
    const memory = memoryService<Deal, number>(deal, {
      rows: [
        { id: 1, name: "Acme", stage: "open", amount: 1200.5 },
        { id: 2, name: "Globex", stage: "open", amount: 300 },
        { id: 3, name: "Initech", stage: "won", amount: 50 },
      ],
      requests: {
        "{id}/move": (body) => {
          if (options.refuse) throw options.refuse()
          return { stage: body.stage, ...(body.reason === undefined ? {} : { reason: body.reason }) }
        },
      },
    })
    const deals = defineResource("deals", {
      one: "Deal",
      other: "Deals",
      service: memory,
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: text(),
        stage: choice(defineValues({ open: "Open", won: "Won", lost: "Lost", void: "Void" }), {
          required: true,
          column: false,
        }),
        amount: money({ required: true, units: MoneyUnits.major, currency: "EUR" }),
        reason: text({ column: false }),
      },
    })
    const board = defineBoard(deals, {
      groupBy: "stage",
      columns: defineValues({ open: "Open", won: "Won", lost: "Lost", void: "Void" }),
      total: "amount",
      ...(options.limit === undefined ? {} : { limit: options.limit }),
      move: {
        request: { path: "{id}/move" },
        into: {
          lost: {
            label: "Mark as lost",
            input: { reason: text({ label: "Reason", required: true, minLength: 3 }) },
          },
          void: { label: "Void the deal", confirm: { tone: "destructive", title: "Void it?" } },
        },
      },
    })
    render(
      <Layer user={editor} router={memoryRouter("/deals")}>
        <ResourceBoard board={board} moveMenu />
      </Layer>,
    )
    return { memory }
  }

  test("a drop there opens the form, and closing it leaves the card where it was", async () => {
    const user = userEvent.setup({ delay: null })
    const { memory } = showDeals()
    const dialog = await dropOnLost(user)
    expect(memory.rows()[0]!.stage).toBe("open")
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }))
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
    expect(namesIn("Open")).toEqual(["Acme", "Globex"])
    expect(namesIn("Lost")).toEqual([])
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move Acme" }))
    expect(memory.rows()[0]!.stage).toBe("open")
  })

  test("the answer goes with the move, and the card follows", async () => {
    const user = userEvent.setup({ delay: null })
    const { memory } = showDeals()
    const dialog = await dropOnLost(user)
    await user.type(within(dialog).getByRole("textbox", { name: /Reason/u }), "Too expensive")
    await user.click(within(dialog).getByRole("button", { name: "Mark as lost" }))
    await waitFor(() => {
      expect(namesIn("Lost")).toEqual(["Acme"])
    })
    expect(memory.rows()[0]).toMatchObject({ stage: "lost", reason: "Too expensive" })
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  test("the server's field error lands on its field, with the dialog open and the card in place", async () => {
    const user = userEvent.setup({ delay: null })
    showDeals({
      refuse: () =>
        new ServiceFailure(
          serviceError(ServiceErrorKind.validation, "Invalid", {
            fields: [{ path: "reason", message: "Pick one of the list." }],
          }),
        ),
    })
    const dialog = await dropOnLost(user)
    const reason = within(dialog).getByRole("textbox", { name: /Reason/u })
    await user.type(reason, "Too expensive")
    await user.click(within(dialog).getByRole("button", { name: "Mark as lost" }))
    expect(await within(dialog).findByText("Pick one of the list.")).toBeTruthy()
    expect(reason.getAttribute("aria-invalid")).toBe("true")
    expect(namesIn("Open")).toContain("Acme")
  })

  test("each card's menu moves it, or asks first", async () => {
    const user = userEvent.setup({ delay: null })
    const { memory } = showDeals()
    await screen.findByText("Acme")
    await user.click(screen.getByRole("button", { name: "Move Acme to…" }))
    const items = await screen.findAllByRole("menuitem")
    expect(items.map((item) => item.textContent)).toEqual(["Won", "Lost", "Void"])
    await user.click(items[0]!)
    await waitFor(() => {
      expect(memory.rows()[0]!.stage).toBe("won")
    })
    await user.click(screen.getByRole("button", { name: "Move Globex to…" }))
    await user.click(await screen.findByRole("menuitem", { name: "Lost" }))
    expect(await screen.findByRole("dialog", { name: "Mark as lost" })).toBeTruthy()
    expect(memory.rows()[1]!.stage).toBe("open")
  })

  test("each column adds its cards up, as the amount's column prints it", async () => {
    showDeals()
    await screen.findByText("Acme")
    const summary = screen.getByRole("region", { name: "Open" }).querySelector('[data-slot="board-column-summary"]')
    expect(summary?.textContent).toContain("1,500.50")
    expect(summary?.textContent).toContain("€")
  })

  test("a board that stopped at its limit says the total adds the loaded cards", async () => {
    showDeals({ limit: 1 })
    await screen.findByText("Acme")
    const summary = screen.getByRole("region", { name: "Open" }).querySelector('[data-slot="board-column-summary"]')
    expect(summary?.textContent).toContain("Amount (loaded cards): €1,200.50")
  })

  test("an agent gives what the column asks, is told when it's missing, and can't confirm for a person", async () => {
    const { memory } = showDeals()
    await screen.findByText("Acme")
    const missing = await move("Acme", "Lost")
    expect(missing.ok).toBe(false)
    expect(missing.error?.message).toContain("reason")
    expect(memory.rows()[0]!.stage).toBe("open")
    const moved = await move("Acme", "Lost", { reason: "Too expensive" })
    expect(moved.ok, moved.error?.message).toBe(true)
    expect(memory.rows()[0]).toMatchObject({ stage: "lost", reason: "Too expensive" })
    const voided = await move("Globex", "Void")
    expect(voided.ok).toBe(false)
    expect(parseActionRefusal(voided.error?.message)).toMatchObject({ action: "move", kind: "unavailable" })
    expect(voided.error?.message).toContain("Void the deal")
    expect(memory.rows()[1]!.stage).toBe("open")
  })
})

import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { StrictMode } from "react"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import {
  Aggregate,
  createControllerScope,
  createSession,
  defineAction,
  defineBoard,
  defineDashboard,
  defineErrors,
  defineMetric,
  defineResource,
  defineValues,
  memoryService,
} from "../../src/index.ts"
import { DataLayer, metricQuery, useActionForm, useBoard, useDashboard } from "../../src/react/index.ts"

const Stage = { todo: "todo", doing: "doing", done: "done" } as const
const taskSchema = z.object({ id: z.number(), title: z.string(), stage: z.enum(Stage) })
type Task = z.infer<typeof taskSchema>

const stages = defineValues(Stage, { labels: { todo: "To do", doing: "Doing", done: "Done" } })

function makeFixture() {
  const service = memoryService<Task, number>(taskSchema, {
    rows: [
      { id: 1, title: "Plan", stage: "todo" },
      { id: 2, title: "Code", stage: "doing" },
      { id: 3, title: "Ship", stage: "done" },
    ],
  })
  const tasks = defineResource<Task>()({
    key: "tasks",
    schema: taskSchema,
    service,
    title: (row) => row.title,
    columns: [{ key: "title" }, { key: "stage", values: stages }],
  })
  const board = defineBoard(tasks, { groupBy: "stage" })
  const count = defineMetric(tasks, { id: "total", aggregate: Aggregate.count })
  const dashboard = defineDashboard({ id: "tasks-dash", metrics: [count] })
  const quickAdd = defineAction<unknown, { title: string }, Task>({
    id: "tasks.quick-add",
    input: z.object({ title: z.string().min(1) }),
    resource: tasks,
    run: (_target, input, context) => service.create({ title: input.title, stage: "todo" }, { signal: context.signal }),
    success: "Task added.",
  })
  return { tasks, board, dashboard, count, quickAdd }
}

afterEach(() => {
  cleanup()
})

describe("useActionForm, useBoard and useDashboard backed by defineController", () => {
  test("register in DataLayer.scope, survive StrictMode, settle and clean up observers on unmount", async () => {
    const { board, dashboard, quickAdd } = makeFixture()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const session = createSession({ user: { id: 1 }, can: () => true })
    const scope = createControllerScope()
    const fixedNow = Date.UTC(2026, 11, 12, 12)

    function Workspace() {
      const boardState = useBoard(board)
      const dashState = useDashboard(dashboard, { now: fixedNow })
      const formState = useActionForm(quickAdd)
      return (
        <div>
          <span data-testid="todo-count">{String(boardState.lists.todo?.length ?? 0)}</span>
          <span data-testid="dash-count">{String(dashState.tiles[0]?.value?.value ?? -1)}</span>
          <span data-testid="form-msg">{formState.message ?? ""}</span>
          <button type="button" onClick={() => void formState.submit({ title: "New task" })}>
            Add
          </button>
        </div>
      )
    }

    const rendered = render(
      <StrictMode>
        <DataLayer client={client} session={session} scope={scope}>
          <Workspace />
        </DataLayer>
      </StrictMode>,
    )

    await waitFor(() => {
      expect(screen.getByTestId("todo-count").textContent).toBe("1")
      expect(screen.getByTestId("dash-count").textContent).toBe("3")
    })
    expect(scope.size()).toBe(3)

    act(() => screen.getByRole("button", { name: "Add" }).click())
    await waitFor(() => {
      expect(screen.getByTestId("form-msg").textContent).toBe("Task added.")
      expect(screen.getByTestId("todo-count").textContent).toBe("2")
      expect(screen.getByTestId("dash-count").textContent).toBe("4")
    })

    act(() => scope.reset())
    expect(screen.getByTestId("form-msg").textContent).toBe("")

    rendered.unmount()
    expect(scope.size()).toBe(0)
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((entry) => entry.getObserversCount() === 0),
    ).toBe(true)
  })

  test("useDashboard renders prefetched metrics on SSR with renderToString and leaks zero observers", async () => {
    const { dashboard, count } = makeFixture()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const session = createSession({ user: { id: 1 }, can: () => true })
    const fixedNow = Date.UTC(2026, 11, 12, 12)
    await client.prefetchQuery(metricQuery(count, fixedNow, { session, errors: defineErrors() }))

    function ServerDash() {
      const dash = useDashboard(dashboard, { now: fixedNow })
      return (
        <div>
          <span data-testid="loading">{String(dash.isLoading)}</span>
          <span data-testid="val">{String(dash.tiles[0]?.value?.value ?? -1)}</span>
        </div>
      )
    }

    const html = renderToString(
      <DataLayer client={client} session={session}>
        <ServerDash />
      </DataLayer>,
    )

    expect(html).toContain('data-testid="loading">false<')
    expect(html).toContain('data-testid="val">3<')
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((entry) => entry.getObserversCount() === 0),
    ).toBe(true)
  })
})

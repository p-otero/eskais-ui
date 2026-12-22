import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { StrictMode } from "react"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import {
  ActionScope,
  choiceField,
  createSession,
  data as dataField,
  defineAction,
  defineApp,
  defineErrors,
  defineResource,
  defineValues,
  memoryService,
  textField,
} from "../../src/index.ts"
import { Aggregate, defineBoard, defineDashboard, defineMetric } from "../../src/entry/features.ts"
import { createControllerScope } from "../../src/controller/controller.ts"
import { DataLayer, useActionForm } from "../../src/react/index.ts"
import { metricQuery } from "../../src/react/dashboard-controller.ts"
import { useBoard, useDashboard } from "../../src/react/entry/features.ts"

const Stage = { todo: "todo", doing: "doing", done: "done" } as const
const taskSchema = z.object({ id: z.number(), title: z.string(), stage: z.enum(Stage) })
type Task = z.infer<typeof taskSchema>

const stages = defineValues({ todo: "To do", doing: "Doing", done: "Done" })

function makeFixture() {
  const service = memoryService<Task, number>(taskSchema, {
    rows: [
      { id: 1, title: "Plan", stage: "todo" },
      { id: 2, title: "Code", stage: "doing" },
      { id: 3, title: "Ship", stage: "done" },
    ],
  })
  const tasks = defineResource("tasks", {
    one: "Task",
    other: "Tasks",
    service,
    title: (row) => row.title,
    fields: {
      id: dataField(z.number()),
      title: textField(),
      stage: choiceField(stages, { required: true }),
    },
  })
  const board = defineBoard(tasks, { groupBy: "stage" })
  const count = defineMetric(tasks, { id: "total", aggregate: Aggregate.count })
  const dashboard = defineDashboard({ id: "tasks-dash", metrics: [count] })
  const quickAdd = defineAction(tasks, {
    id: "tasks.quick-add",
    scope: ActionScope.global,
    input: {
      title: textField({ required: true }),
    },
    run: (input, context) => service.create({ title: input.title, stage: "todo" }, { signal: context.signal }),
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
    const user = { id: 1 }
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
        <DataLayer client={client} app={defineApp()} user={user} scope={scope}>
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
    const user = { id: 1 }
    const fixedNow = Date.UTC(2026, 11, 12, 12)
    await client.prefetchQuery(
      metricQuery(count, fixedNow, { session: createSession({ user }), errors: defineErrors() }),
    )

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
      <DataLayer client={client} app={defineApp()} user={user}>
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

// Spec: @vitest-environment node

import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  ActionTargetKind,
  Aggregate,
  createSession,
  defineAction,
  defineBoard,
  defineDashboard,
  defineMetric,
  defineResource,
  defineSearch,
  defineValues,
  memoryService,
  ResourceAction,
} from "../../src/index.ts"
import { createAppTest } from "../../src/react/index.ts"
import { backoffice } from "../fixtures.ts"

const Stage = { todo: "todo", doing: "doing", done: "done" } as const
const taskSchema = z.object({ id: z.number(), title: z.string(), stage: z.enum(Stage) })
type Task = z.infer<typeof taskSchema>
const stages = defineValues(Stage, { labels: { todo: "To do", doing: "Doing", done: "Done" } })

describe("createAppTest", () => {
  test("drives multiple controllers and roles declaratively in pure Node with zero QueryClient boilerplate", async () => {
    expect(typeof document).toBe("undefined")
    const { customers, countries } = backoffice({ count: 8 })
    const admin = createSession({ user: { id: 1 }, can: () => true })
    const viewer = createSession({ user: { id: 2 }, can: (op) => op !== ResourceAction.update })
    const taskService = memoryService<Task, number>(taskSchema, {
      rows: [
        { id: 1, title: "Spec", stage: "todo" },
        { id: 2, title: "Build", stage: "doing" },
      ],
    })
    const tasks = defineResource<Task>()({
      key: "apptest-tasks",
      schema: taskSchema,
      service: taskService,
      columns: [{ key: "title" }, { key: "stage", values: stages }],
    })
    const tasksBoard = defineBoard(tasks, { groupBy: "stage", wipLimits: { doing: 1 } })
    const totalTasks = defineMetric(tasks, { id: "total", aggregate: Aggregate.count })
    const tasksDash = defineDashboard({ id: "tasks-dash", metrics: [totalTasks] })
    const countrySearch = defineSearch({ resources: [countries], debounce: 10 })
    const rename = defineAction<Task, { title: string }, Task>({
      id: "tasks.rename",
      resource: tasks,
      input: z.object({ title: z.string().min(1) }),
      can: (_target, session) =>
        session?.can(ResourceAction.update) === true ? true : { allowed: false, reason: "Admins only" },
      run: (target, input, ctx) => {
        const id = target.kind === ActionTargetKind.row ? target.row.id : 1
        return taskService.update(id, { title: input.title }, { signal: ctx.signal })
      },
      success: "Renamed.",
    })

    const app = createAppTest({ session: admin })
    const list = app.list(customers)
    const board = app.board(tasksBoard)
    const dash = app.dashboard(tasksDash)
    const count = app.count(customers)
    const search = app.search(countrySearch)
    const adminForm = app.actionForm(rename, { target: { kind: ActionTargetKind.row, row: taskService.rows()[0]! } })
    const viewerForm = app.with({ session: viewer }).actionForm(rename, {
      target: { kind: ActionTargetKind.row, row: taskService.rows()[0]! },
    })

    await app.settled()
    expect(list.getState().rows).toHaveLength(8)
    expect(board.getState().lists.todo).toHaveLength(1)
    expect(board.checkMove(board.getState().lists.todo![0]!, "doing")).toMatchObject({ allowed: false })
    expect(dash.getState().tiles[0]?.value?.value).toBe(2)
    expect(count.getState().count).toBe(8)

    search.setText("Espa")
    await app.settled()
    expect(search.getState().results?.hits[0]?.title).toBe("España")

    const refused = await viewerForm.submit({ title: "Nope" })
    expect(refused).toMatchObject({ outcome: "failed", root: "Admins only" })

    const done = await adminForm.submit({ title: "Updated Spec" })
    expect(done).toMatchObject({ outcome: "done", message: "Renamed." })

    await app.reset()
    expect(adminForm.getState().message).toBeUndefined()

    expect(() => app.assertNoLeaks()).toThrow(/leaked/u)
    app.dispose()
    expect(() => app.assertNoLeaks()).not.toThrow()
  })
})

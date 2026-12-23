// Spec: @vitest-environment node

import { describe, expect, test } from "vitest"
import { z } from "zod"

import { Aggregate, defineBoard, defineDashboard, defineMetric, defineSearch } from "../../src/entry/features.ts"
import {
  choiceField,
  data,
  defineAction,
  defineApp,
  defineResource,
  defineValues,
  memoryService,
  textField,
} from "../../src/index.ts"
import { backoffice } from "../fixtures.ts"
import { denied } from "../decisions.ts"
import { createAppTest } from "../../src/testing/index.ts"

const Stage = { todo: "todo", doing: "doing", done: "done" } as const
const taskSchema = z.object({ id: z.number(), title: z.string(), stage: z.enum(Stage) })
type Task = z.infer<typeof taskSchema>
const stages = defineValues({ todo: "To do", doing: "Doing", done: "Done" })

describe("createAppTest", () => {
  test("drives multiple controllers and roles declaratively in pure Node with zero QueryClient boilerplate", async () => {
    expect(typeof document).toBe("undefined")
    const { customers, countries } = backoffice({ count: 8 })
    const admin = { id: 1, permissions: ["tasks.update"] }
    const viewer = { id: 2, permissions: [] }
    const taskService = memoryService<Task, number>(taskSchema, {
      rows: [
        { id: 1, title: "Spec", stage: "todo" },
        { id: 2, title: "Build", stage: "doing" },
      ],
    })
    const tasks = defineResource("apptest-tasks", {
      one: "Task",
      other: "Tasks",
      service: taskService,
      title: (row) => row.title,
      fields: {
        id: data(z.number()),
        title: textField(),
        stage: choiceField(stages, { required: true }),
      },
    })
    const tasksBoard = defineBoard(tasks, { groupBy: "stage", wipLimits: { doing: 1 } })
    const totalTasks = defineMetric(tasks, { id: "total", aggregate: Aggregate.count })
    const tasksDash = defineDashboard({ id: "tasks-dash", metrics: [totalTasks] })
    const countrySearch = defineSearch({ resources: [countries], debounce: 10 })
    const rename = defineAction(tasks, {
      id: "tasks.rename",
      input: {
        title: textField({ required: true }),
      },
      can: ({ has }) => (has("tasks.update") ? true : { allowed: false, reason: "Admins only" }),
      run: (row, input, ctx) => taskService.update(row.id, { title: input.title }, { signal: ctx.signal }),
      success: "Renamed.",
    })

    const app = createAppTest(defineApp({}), { as: admin })
    const list = app.list(customers)
    const board = app.board(tasksBoard)
    const dash = app.dashboard(tasksDash)
    const count = app.count(customers)
    const search = app.search(countrySearch)
    const adminForm = app.actionForm(rename, { on: taskService.rows()[0]! })
    const viewerForm = app.as(viewer).actionForm(rename, {
      on: taskService.rows()[0]!,
    })

    await app.settled()
    expect(list.getState().rows).toHaveLength(8)
    expect(board.getState().lists.todo).toHaveLength(1)
    expect(board.checkMove(board.getState().lists.todo![0]!, "doing")).toEqual(denied())
    expect(dash.getState().tiles[0]?.value?.value).toBe(2)
    expect(count.getState().count).toBe(8)

    search.setText("Espa")
    await app.settled()
    expect(search.getState().results?.hits[0]?.title).toBe("España")

    const refused = await viewerForm.submit({ title: "Nope" })
    expect(refused).toMatchObject({ ok: false, reason: "denied", root: "Admins only" })

    const done = await adminForm.submit({ title: "Updated Spec" })
    expect(done).toMatchObject({ ok: true, message: "Renamed." })

    await app.reset()
    expect(adminForm.getState().message).toBeUndefined()

    expect(() => app.assertNoLeaks()).toThrow(/leaked/u)
    app.dispose()
    expect(() => app.assertNoLeaks()).not.toThrow()
  })
})

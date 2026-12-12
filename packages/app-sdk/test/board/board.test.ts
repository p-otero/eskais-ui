import { describe, expect, test } from "vitest"
import { z } from "zod"

import en from "../../locales/en.json"
import {
  ActionTargetKind,
  createSession,
  defineBoard,
  defineLocale,
  defineResource,
  defineValues,
  defineWorkflow,
  memoryService,
  ResourceAction,
} from "../../src/index.ts"

const Stage = { todo: "todo", doing: "doing", review: "review", done: "done" } as const

const task = z.object({ id: z.number(), title: z.string(), stage: z.enum(Stage), owner: z.string() })
type Task = z.infer<typeof task>

const stages = defineValues(Stage, {
  labels: { todo: "To do", doing: "Doing", review: "Review", done: "Done" },
  tones: { doing: "info", done: "success" },
})

function setup(rows: Task[] = []) {
  const service = memoryService<Task, number>(task, {
    rows:
      rows.length > 0
        ? rows
        : [
            { id: 1, title: "Write", stage: "todo", owner: "ana" },
            { id: 2, title: "Draw", stage: "doing", owner: "ben" },
            { id: 3, title: "Check", stage: "doing", owner: "ana" },
            { id: 4, title: "Ship", stage: "done", owner: "ben" },
          ],
  })
  const tasks = defineResource<Task>()({
    key: "tasks",
    schema: task,
    service,
    title: (row) => row.title,
    columns: [{ key: "title" }, { key: "stage", values: stages }, { key: "owner" }],
  })
  return { service, tasks }
}

const editor = createSession({ user: { id: 1 }, can: () => true })
const viewer = createSession({
  user: { id: 2 },
  can: (use) => use !== ResourceAction.update || { allowed: false, reason: "Viewers can't change tasks." },
})

describe("defineBoard", () => {
  test("reads a schema's enum as its columns, with the table column's labels and tones", () => {
    const { service } = setup()
    const tasks = defineResource<Task>()({
      key: "tasks",
      schema: task,
      service,
      columns: [{ key: "stage", valueLabels: { todo: "Waiting" }, tones: { done: "success" } }],
    })
    const board = defineBoard(tasks, { groupBy: "stage" })
    const english = defineLocale("en", {
      base: en,
      messages: { resources: { tasks: { values: { stage: { doing: "In progress" } } } } },
    })
    expect(board.in(english).columns()).toMatchObject([
      { value: "todo", label: "Waiting" },
      { value: "doing", label: "In progress" },
      { value: "review", label: "review" },
      { value: "done", label: "done", tone: "success" },
    ])
  })

  test("takes its columns from the groupBy column's values and groups the cards in order", () => {
    const { tasks, service } = setup()
    const board = defineBoard(tasks, { groupBy: "stage", card: ["owner"] })
    expect(board.id).toBe("tasks.board")
    expect(board.columns()).toEqual([
      { value: "todo", label: "To do", tone: undefined, wipLimit: undefined },
      { value: "doing", label: "Doing", tone: "info", wipLimit: undefined },
      { value: "review", label: "Review", tone: undefined, wipLimit: undefined },
      { value: "done", label: "Done", tone: "success", wipLimit: undefined },
    ])
    const lists = board.group(service.rows())
    expect(Object.fromEntries(Object.entries(lists).map(([key, cards]) => [key, cards.map((row) => row.id)]))).toEqual({
      todo: [1],
      doing: [2, 3],
      review: [],
      done: [4],
    })
    expect(board.cardFields().map((column) => column.key)).toEqual(["owner"])
  })

  test("a move is a real update through the workflow's move, and the allowed transitions refuse the rest", async () => {
    const { tasks, service } = setup()
    const board = defineBoard(tasks, {
      groupBy: "stage",
      move: { allowed: { todo: ["doing"], doing: ["review", "todo"], review: ["done", "doing"], done: [] } },
    })
    const write = service.rows()[0]!
    expect(board.checkMove(write, "doing", { session: editor })).toBe(true)
    expect(board.checkMove(write, "done", { session: editor })).toEqual({
      allowed: false,
      reason: "It can't go from To do to Done.",
    })
    expect(board.checkMove(service.rows()[3]!, "todo", { session: editor })).toMatchObject({ allowed: false })
    await board.move.execute({ kind: ActionTargetKind.row, row: write }, { to: "doing" }, { session: editor })
    expect(service.rows()[0]!.stage).toBe("doing")
    await expect(
      board.move.execute({ kind: ActionTargetKind.row, row: service.rows()[0]! }, { to: "done" }, { session: editor }),
    ).rejects.toThrow(/can't go from Doing to Done/u)
  })

  test("a viewer can't move a card, with the resource's reason, and neither can the move action", async () => {
    const { tasks, service } = setup()
    const board = defineBoard(tasks, { groupBy: "stage" })
    const write = service.rows()[0]!
    expect(board.checkMove(write, "doing", { session: viewer })).toEqual({
      allowed: false,
      reason: "Viewers can't change tasks.",
    })
    await expect(
      board.move.execute({ kind: ActionTargetKind.row, row: write }, { to: "doing" }, { session: viewer }),
    ).rejects.toThrow(/Viewers can't change tasks/u)
    expect(service.rows()[0]!.stage).toBe("todo")
  })

  test("a full column takes no card from elsewhere, and a card already in it can stay", () => {
    const { tasks, service } = setup()
    const board = defineBoard(tasks, { groupBy: "stage", wipLimits: { doing: 2 } })
    const rows = service.rows()
    expect(board.columns()[1]).toMatchObject({ value: "doing", wipLimit: 2 })
    expect(board.checkMove(rows[0]!, "doing", { session: editor, rows })).toEqual({
      allowed: false,
      reason: "Doing is at its limit of 2",
    })
    expect(board.checkMove(rows[0]!, "doing", { session: editor })).toBe(true)
    expect(board.checkMove(rows[1]!, "review", { session: editor, rows })).toBe(true)
  })

  test("a workflow given as `move` is the board's, with its own columns and rules", async () => {
    const { tasks, service } = setup()
    const workflow = defineWorkflow({
      resource: tasks,
      field: "stage",
      states: stages,
      final: ["done"],
      transitions: {
        start: { from: ["todo"], to: "doing" },
        submit: { from: ["doing"], to: "review" },
        approve: {
          from: ["review"],
          to: "done",
          when: (row: Task) => row.owner !== "ana" || { allowed: false, reason: "Ana can't approve" },
        },
      },
    })
    const board = defineBoard(tasks, { groupBy: "stage", move: workflow })
    expect(board.workflow).toBe(workflow)
    expect(board.move).toBe(workflow.move)
    const shipped = service.rows()[3]!
    expect(board.checkMove(shipped, "review")).toEqual({ allowed: false, reason: "Done is a final status." })
    await board.move.execute({ kind: ActionTargetKind.row, row: service.rows()[1]! }, { to: "review" }, {})
    expect(service.rows()[1]!.stage).toBe("review")
  })

  test("a run of its own moves the card, and a board without columns is a mistake", async () => {
    const { tasks, service } = setup()
    const moved: string[] = []
    const board = defineBoard(tasks, {
      groupBy: "stage",
      move: {
        run: async (row, to, context) => {
          moved.push(`${String(row.id)}:${to}`)
          return service.update(row.id, { stage: stages.parse(to) ?? "todo" }, context)
        },
      },
    })
    await board.move.execute({ kind: ActionTargetKind.row, row: service.rows()[0]! }, { to: "review" }, {})
    expect(moved).toEqual(["1:review"])
    expect(service.rows()[0]!.stage).toBe("review")
    expect(() => defineBoard(tasks, { groupBy: "owner" })).toThrow(/needs its columns/u)
  })
})

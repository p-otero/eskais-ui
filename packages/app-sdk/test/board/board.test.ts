import { z } from "zod"

import { runGoverned } from "../../src/action/governed.ts"
import { describe, expect, test } from "vitest"

import en from "../../locales/en.json"
import {
  choiceField,
  createSession,
  data,
  defineLocale,
  defineResource,
  defineValues,
  memoryService,
  moneyField,
  msg,
  MoneyUnits,
  numberField,
  TargetKind,
  textField,
} from "../../src/index.ts"
import { defineBoard, defineWorkflow } from "../../src/entry/features.ts"
import { allowed, denied } from "../decisions.ts"

const Stage = { todo: "todo", doing: "doing", review: "review", done: "done" } as const

const task = z.object({ id: z.number(), title: z.string(), stage: z.enum(Stage), owner: z.string() })
type Task = z.infer<typeof task>

const stages = defineValues({
  todo: "To do",
  doing: { label: "Doing", tone: "info" },
  review: "Review",
  done: { label: "Done", tone: "success" },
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
  const tasks = defineResource("tasks", {
    one: "Task",
    other: "Tasks",
    service,
    title: (row) => row.title,
    fields: {
      id: data(z.number()),
      title: textField(),
      stage: choiceField(stages, { required: true }),
      owner: textField(),
    },
    can: {
      update: ({ has }) => has(Permission.tasksUpdate) || { allowed: false, reason: "Viewers can't change tasks." },
    },
  })
  return { service, tasks }
}

const Permission = { tasksUpdate: "tasks.update" } as const
const editor = createSession({ user: { id: 1 }, permissions: [Permission.tasksUpdate] })
const viewer = createSession({ user: { id: 2 } })

describe("defineBoard", () => {
  test("reads a schema's enum as its columns, with the table column's labels and tones", () => {
    const { service } = setup()
    const tasks = defineResource("tasks", {
      one: "Task",
      other: "Tasks",
      service,
      title: (row) => row.title,
      fields: {
        id: data(z.number()),
        title: textField({ column: false }),
        stage: choiceField(
          defineValues({
            todo: "Waiting",
            doing: "Doing",
            review: msg("stages.review"),
            done: { label: "Done", tone: "success" },
          }),
          { required: true },
        ),
        owner: textField({ column: false }),
      },
    })
    const board = defineBoard(tasks, { groupBy: "stage" })
    const english = defineLocale("en", {
      base: en,
      messages: {
        stages: { review: "In review" },
        resources: { tasks: { values: { stage: { doing: "In progress", review: "Unused" } } } },
      },
    })
    expect(board.in(english).columns()).toMatchObject([
      { value: "todo", label: "Waiting" },
      { value: "doing", label: "In progress" },
      { value: "review", label: "In review" },
      { value: "done", label: "Done", tone: "success" },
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
    expect(board.checkMove(write, "doing", { session: editor })).toEqual(allowed)
    expect(board.checkMove(write, "done", { session: editor })).toEqual(denied("It can't go from To do to Done."))
    expect(board.checkMove(service.rows()[3]!, "todo", { session: editor })).toEqual(denied())
    await runGoverned(board.move, { kind: TargetKind.row, row: write }, { to: "doing" }, { session: editor })
    expect(service.rows()[0]!.stage).toBe("doing")
    await expect(
      runGoverned(board.move, { kind: TargetKind.row, row: service.rows()[0]! }, { to: "done" }, { session: editor }),
    ).rejects.toThrow(/can't go from Doing to Done/u)
  })

  test("a viewer can't move a card, with the resource's reason, and neither can the move action", async () => {
    const { tasks, service } = setup()
    const board = defineBoard(tasks, { groupBy: "stage" })
    const write = service.rows()[0]!
    expect(board.checkMove(write, "doing", { session: viewer })).toEqual(denied("Viewers can't change tasks."))
    await expect(
      runGoverned(board.move, { kind: TargetKind.row, row: write }, { to: "doing" }, { session: viewer }),
    ).rejects.toThrow(/Viewers can't change tasks/u)
    expect(service.rows()[0]!.stage).toBe("todo")
  })

  test("a full column takes no card from elsewhere, and a card already in it can stay", () => {
    const { tasks, service } = setup()
    const board = defineBoard(tasks, { groupBy: "stage", wipLimits: { doing: 2 } })
    const rows = service.rows()
    expect(board.columns()[1]).toMatchObject({ value: "doing", wipLimit: 2 })
    expect(board.checkMove(rows[0]!, "doing", { session: editor, rows })).toEqual(denied("Doing is at its limit of 2"))
    expect(board.checkMove(rows[0]!, "doing", { session: editor })).toEqual(allowed)
    expect(board.checkMove(rows[1]!, "review", { session: editor, rows })).toEqual(allowed)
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
          can: ({ row }) => row.owner !== "ana" || { allowed: false, reason: "Ana can't approve" },
        },
      },
    })
    const board = defineBoard(tasks, { groupBy: "stage", move: workflow })
    expect(board.workflow).toBe(workflow)
    expect(board.move).toBe(workflow.move)
    const shipped = service.rows()[3]!
    expect(board.checkMove(shipped, "review", { session: editor })).toEqual(denied("Done is a final status."))
    await runGoverned(
      board.move,
      { kind: TargetKind.row, row: service.rows()[1]! },
      { to: "review" },
      { session: editor },
    )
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
    await runGoverned(
      board.move,
      { kind: TargetKind.row, row: service.rows()[0]! },
      { to: "review" },
      { session: editor },
    )
    expect(moved).toEqual(["1:review"])
    expect(service.rows()[0]!.stage).toBe("review")
    expect(() => defineBoard(tasks, { groupBy: "owner" })).toThrow(/needs its columns/u)
  })

  test("a column asks for an input, and a request sends the column and the input in one call", async () => {
    const sent: unknown[] = []
    const lost = z.object({ id: z.number(), stage: z.enum(["open", "lost"]), amount: z.number() })
    type Deal = z.infer<typeof lost>
    const service = memoryService<Deal, number>(lost, {
      rows: [
        { id: 1, stage: "open", amount: 10.5 },
        { id: 2, stage: "open", amount: 20 },
      ],
      requests: {
        "{id}/move": (body) => {
          sent.push(body)
          return { stage: body.stage }
        },
      },
    })
    const deals = defineResource("deals", {
      one: "Deal",
      other: "Deals",
      service,
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        stage: choiceField(defineValues({ open: "Open", lost: "Lost" }), { required: true, column: false }),
        amount: numberField({ required: true }),
      },
    })
    const board = defineBoard(deals, {
      groupBy: "stage",
      total: "amount",
      move: {
        request: { path: "{id}/move" },
        into: {
          lost: {
            label: "Mark as lost",
            input: { reason: textField({ required: true }) },
            defaults: { reason: "price" },
          },
        },
      },
    })
    const row = service.rows()[0]!
    const step = board.workflow.stepTo(row, "lost", { session: editor })!
    expect(step).toMatchObject({ asks: true, label: "Mark as lost", decision: allowed })
    const context = { signal: new AbortController().signal, session: editor }
    const target = { kind: TargetKind.row, row } as const
    await runGoverned(step.action, target, { reason: "price" }, context)
    await runGoverned(
      board.move,
      { kind: TargetKind.row, row: service.rows()[1]! },
      { to: "lost", reason: "time" },
      context,
    )
    expect(sent).toEqual([
      { stage: "lost", reason: "price" },
      { stage: "lost", reason: "time" },
    ])
    expect(board.totalOf(service.rows())).toEqual({ label: "Amount", text: "30.5" })
    const cents = defineResource("cents", {
      one: "Deal",
      other: "Deals",
      service,
      title: (record) => String(record.id),
      fields: {
        id: data(z.number()),
        stage: choiceField(defineValues({ open: "Open", lost: "Lost" }), { required: true, column: false }),
        currency: textField({ column: false }),
        amount: moneyField({ required: true, units: MoneyUnits.minor, currencyField: "currency" }),
      },
    })
    const rows = [
      { ...service.rows()[0]!, stage: "open" as const, currency: "EUR", amount: 1234 },
      { ...service.rows()[0]!, stage: "open" as const, currency: "EUR", amount: 1 },
      { ...service.rows()[0]!, stage: "lost" as const, currency: "JPY", amount: 1500 },
    ]
    expect(defineBoard(cents, { groupBy: "stage", total: "amount" }).totalOf(rows)?.text).toBe("€12.35 and ¥1,500")
    expect(defineBoard(deals, { groupBy: "stage" }).totalOf(service.rows())).toBeUndefined()
  })
})

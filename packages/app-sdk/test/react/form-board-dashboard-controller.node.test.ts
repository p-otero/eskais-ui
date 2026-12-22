// Spec: @vitest-environment node

import { QueryClient } from "@tanstack/react-query"
import { describe, expect, test } from "vitest"
import { z } from "zod"

import esCatalog from "../../locales/es.json"
import {
  Aggregate,
  Compare,
  defineBoard,
  defineDashboard,
  defineMetric,
  MetricFormat,
} from "../../src/entry/features.ts"
import {
  ActionRefusedError,
  choiceField,
  data,
  datetimeField,
  flagField,
  numberField,
  textField,
  TextFormat,
} from "../../src/index.ts"
import { createControllerScope } from "../../src/controller/controller.ts"
import {
  ActionFailure,
  createSession,
  defineAction,
  defineErrors,
  defineLocale,
  defineResource,
  defineValues,
  defineView,
  memoryService,
  msg,
  restErrors,
  ServiceFailure,
} from "../../src/index.ts"
import { createActionForm } from "../../src/react/action-form-controller.ts"
import { createBoard } from "../../src/react/board-controller.ts"
import { createDashboard } from "../../src/react/dashboard-controller.ts"
import { invalidateResource } from "../../src/react/index.ts"
import { allowed, denied } from "../decisions.ts"

const Stage = { todo: "todo", doing: "doing", review: "review", done: "done" } as const
const taskSchema = z.object({ id: z.number(), title: z.string(), stage: z.enum(Stage), owner: z.string() })
type Task = z.infer<typeof taskSchema>

const stages = defineValues({
  todo: "To do",
  doing: { label: "Doing", tone: "info" },
  review: "Review",
  done: { label: "Done", tone: "success" },
})

const OrderStatus = { open: "open", paid: "paid", void: "void" } as const
const orderSchema = z.object({
  id: z.number(),
  status: z.enum(OrderStatus),
  total: z.number(),
  createdAt: z.string(),
})
type Order = z.infer<typeof orderSchema>

const es = defineLocale("es", {
  base: esCatalog,
  messages: {
    errors: { codes: { min_length: "{field}: al menos {min} caracteres." } },
    members: {
      invited: "Invitación enviada a {email}.",
      someTaken: "{count} ya estaban ocupadas.",
      bookFree: "Reservar libres",
    },
  },
})

function makeTaskBoard(options: { failMove?: boolean } = {}) {
  const service = memoryService<Task, number>(taskSchema, {
    rows: [
      { id: 1, title: "Write spec", stage: "todo", owner: "ana" },
      { id: 2, title: "Build UI", stage: "doing", owner: "ben" },
      { id: 3, title: "Review PR", stage: "doing", owner: "ana" },
      { id: 4, title: "Release", stage: "done", owner: "ben" },
    ],
  })
  const wrappedService =
    options.failMove === true
      ? {
          ...service,
          update: () => Promise.reject(new ServiceFailure(restErrors({ status: 500, body: { detail: "boom" } }))),
        }
      : service
  const tasks = defineResource("tasks", {
    one: "Task",
    other: "Tasks",
    service: wrappedService,
    title: (row) => row.title,
    fields: {
      id: data(z.number()),
      title: textField(),
      stage: choiceField(stages, { required: true }),
      owner: textField({ filter: true }),
    },
  })
  const board = defineBoard(tasks, {
    groupBy: "stage",
    card: ["owner"],
    wipLimits: { doing: 2 },
    move: {
      allowed: { todo: ["doing"], doing: ["review", "todo"], review: ["done", "doing"], done: [] },
    },
  })
  return { service, tasks, board }
}

function makeOrderDashboard(baseNow: number) {
  const daysAgo = (days: number) => new Date(baseNow - days * 86_400_000).toISOString()
  const service = memoryService<Order, number>(orderSchema, {
    rows: [
      { id: 1, status: "paid", total: 120, createdAt: daysAgo(1) },
      { id: 2, status: "paid", total: 80, createdAt: daysAgo(3) },
      { id: 3, status: "open", total: 40, createdAt: daysAgo(2) },
      { id: 4, status: "paid", total: 100, createdAt: daysAgo(10) },
      { id: 5, status: "void", total: 50, createdAt: daysAgo(12) },
    ],
  })
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => row.createdAt,
    fields: {
      id: data(z.number()),
      status: choiceField(defineValues({ open: "Open", paid: "Paid", void: "Void" }), { required: true, filter: true }),
      total: numberField({ required: true }),
      createdAt: datetimeField({ filter: true }),
    },
    can: { list: ({ has }) => has("orders.read") },
  })
  const revenue = defineMetric(orders, {
    id: "revenue",
    aggregate: Aggregate.sum,
    field: "total",
    filter: { status: "paid" },
    period: { field: "createdAt", days: 7 },
    compare: Compare.previousPeriod,
    format: MetricFormat.currency,
    currency: "USD",
  })
  const count = defineMetric(orders, { id: "count", aggregate: Aggregate.count })
  const dashboard = defineDashboard({ id: "sales", metrics: [revenue, count] })
  return { service, orders, dashboard }
}

describe("createActionForm in pure Node", () => {
  test("validates fields, strips transient inputs, maps server 422 codes, handles partial retry and reset", async () => {
    expect(typeof document).toBe("undefined")
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const scope = createControllerScope()
    const sent: unknown[] = []
    const Step = { invalid: 0, series: 1, ok: 2 } as const
    let mode: (typeof Step)[keyof typeof Step] = Step.invalid

    const invite = defineAction({
      id: "members.invite",
      input: {
        email: textField({ required: true }),
        password: textField({ format: TextFormat.password, required: true }),
        repeat: textField({ label: "Repeat", transient: true }),
        skipConflicts: flagField(),
      },
      check: ({ password, repeat }) => ({ repeat: password === repeat ? undefined : "Repítela igual." }),
      run: (input) => {
        sent.push(input)
        if (mode === Step.invalid) {
          return Promise.reject(
            new ServiceFailure(
              restErrors({
                status: 422,
                body: {
                  code: "validation_failed",
                  errors: [{ field: "password", code: "min_length", message: "short", params: { min: 8 } }],
                },
              }),
            ),
          )
        }
        if (mode === Step.series && input.skipConflicts !== true) {
          return Promise.reject(
            new ServiceFailure(restErrors({ status: 409, body: { code: "series_conflict", conflicts: [1, 2] } })),
          )
        }
        return Promise.resolve({ email: input.email })
      },
      success: (result) => msg("members.invited", { email: result.email }),
    })

    const form = createActionForm(invite, {
      client,
      scope,
      locale: es,
      errors: defineErrors({ retry: { attempts: 0 } }),
      label: () => "Contraseña",
      partial: (answer) =>
        answer.error?.code === "series_conflict"
          ? {
              message: msg("members.someTaken", { count: 2 }),
              retry: { label: msg("members.bookFree"), input: { skipConflicts: true } },
            }
          : undefined,
    })

    const clientFail = await form.submit({ email: "ana@x.es", password: "secret", repeat: "mismatch" })
    expect(clientFail).toMatchObject({
      ok: false,
      reason: ActionFailure.invalid,
      fields: { repeat: "Repítela igual." },
    })
    expect(sent).toEqual([])

    const server422 = await form.submit({ email: "ana@x.es", password: "123", repeat: "123" })
    expect(server422).toMatchObject({
      ok: false,
      reason: ActionFailure.invalid,
      fields: { password: "Contraseña: al menos 8 caracteres." },
    })
    expect(sent).toEqual([{ email: "ana@x.es", password: "123" }])

    mode = Step.series
    const partial = await form.submit({ email: "ana@x.es", password: "secret123", repeat: "secret123" })
    expect(partial).toMatchObject({
      ok: false,
      partial: { message: "2 ya estaban ocupadas.", retryLabel: "Reservar libres" },
    })
    expect(form.getState().partial?.retryLabel).toBe("Reservar libres")

    const retried = await form.retry()
    expect(retried).toMatchObject({
      ok: true,
      partial: undefined,
      message: "Invitación enviada a ana@x.es.",
    })
    expect(form.getState().message).toBe("Invitación enviada a ana@x.es.")

    scope.reset()
    expect(form.getState().message).toBeUndefined()
    expect(form.getState().result).toBeUndefined()
    form.dispose()
  })

  test("refuses disallowed action without running", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    let ran = false
    const closed = defineAction({
      id: "members.closed",
      input: {
        note: textField(),
      },
      can: () => ({ allowed: false, reason: "Closed for maintenance." }),
      run: () => {
        ran = true
        return Promise.resolve()
      },
    })
    const form = createActionForm(closed, { client })
    const outcome = await form.submit({ note: "hi" })
    expect(ran).toBe(false)
    expect(outcome).toMatchObject({
      ok: false,
      reason: ActionFailure.denied,
      decision: { reason: "Closed for maintenance." },
      root: "Closed for maintenance.",
    })
    expect(form.getState().rootError).toBe("Closed for maintenance.")
    form.dispose()
  })
})

describe("createBoard in pure Node", () => {
  test("groups cards, enforces WIP and transitions, filters reactively via view, moves and rolls back", async () => {
    expect(typeof document).toBe("undefined")
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const scope = createControllerScope()
    const editor = createSession({ user: { id: 1 } })
    const { board, tasks } = makeTaskBoard()
    const view = defineView(tasks)

    const ctrl = createBoard(board, { client, view, session: editor, scope })
    await ctrl.settled()

    const initial = ctrl.getState()
    expect(initial.lists.todo?.map((r) => r.id)).toEqual([1])
    expect(initial.lists.doing?.map((r) => r.id)).toEqual([2, 3])
    expect(initial.lists.done?.map((r) => r.id)).toEqual([4])

    const todoCard = initial.lists.todo![0]!
    const doingCard = initial.lists.doing![0]!
    expect(ctrl.checkMove(todoCard, "doing")).toEqual(denied())
    await expect(ctrl.move(todoCard, "doing")).rejects.toBeInstanceOf(ActionRefusedError)

    await ctrl.move(doingCard, "review")
    await ctrl.settled()
    expect(ctrl.getState().lists.doing?.map((r) => r.id)).toEqual([3])
    expect(ctrl.getState().lists.review?.map((r) => r.id)).toEqual([2])

    expect(ctrl.checkMove(todoCard, "doing")).toEqual(allowed)
    await ctrl.move(todoCard, "doing")
    await ctrl.settled()
    expect(ctrl.getState().lists.todo).toEqual([])
    expect(ctrl.getState().lists.doing?.map((r) => r.id)).toEqual([1, 3])

    view.setState({ filter: { owner: "ana" } })
    await ctrl.settled()
    expect(ctrl.getState().rows.map((r) => r.owner)).toEqual(["ana", "ana"])

    scope.reset()
    await ctrl.settled()
    expect(ctrl.getState().rows).toHaveLength(4)
    ctrl.dispose()

    const failing = makeTaskBoard({ failMove: true })
    const failClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const failCtrl = createBoard(failing.board, { client: failClient, session: editor })
    await failCtrl.settled()
    const card = failCtrl.getState().lists.doing![0]!
    await expect(failCtrl.move(card, "review")).rejects.toBeInstanceOf(ServiceFailure)
    expect(failCtrl.getState().lists.doing?.map((r) => r.id)).toEqual([2, 3])
    failCtrl.dispose()
  })
})

describe("createDashboard in pure Node", () => {
  test("loads readable tiles, shifts time windows with setNow, reloads on invalidation and resets cleanly", async () => {
    expect(typeof document).toBe("undefined")
    const baseNow = Date.UTC(2026, 11, 12, 12)
    const { dashboard, orders, service } = makeOrderDashboard(baseNow)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const scope = createControllerScope()
    const admin = createSession({ user: { id: 1 }, permissions: ["orders.read"] })
    const reader = createSession({ user: { id: 2 } })

    const ctrl = createDashboard(dashboard, { client, now: baseNow, session: admin, scope })
    await ctrl.settled()

    const first = ctrl.getState()
    expect(first.isLoading).toBe(false)
    expect(first.tiles.map((t) => [t.metric.id, t.value?.value])).toEqual([
      ["revenue", 200],
      ["count", 5],
    ])
    expect(first.tiles[0]?.value?.previous).toBe(100)

    ctrl.setNow(baseNow - 7 * 86_400_000)
    await ctrl.settled()
    expect(ctrl.getState().tiles[0]?.value?.value).toBe(100)

    await service.create(
      { status: "paid", total: 50, createdAt: new Date(baseNow - 86_400_000).toISOString() },
      { signal: new AbortController().signal },
    )
    scope.reset()
    await invalidateResource(client, orders)
    await ctrl.settled()
    expect(ctrl.getState().now).toBe(baseNow)
    expect(ctrl.getState().tiles.map((t) => [t.metric.id, t.value?.value])).toEqual([
      ["revenue", 250],
      ["count", 6],
    ])

    ctrl.dispose()
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((entry) => entry.getObserversCount() === 0),
    ).toBe(true)

    const restricted = createDashboard(dashboard, { client, now: baseNow, session: reader })
    await restricted.settled()
    expect(restricted.getState().tiles).toEqual([])
    restricted.dispose()
  })
})

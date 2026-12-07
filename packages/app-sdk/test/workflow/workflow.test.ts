import { describe, expect, test } from "vitest"
import { z } from "zod"

import en from "../../locales/en.json"
import es from "../../locales/es.json"
import {
  ActionScope,
  ActionTargetKind,
  AppActionRefusedError,
  createSession,
  defineLocale,
  definePermissions,
  defineResource,
  defineValues,
  defineWorkflow,
  isRecord,
  memoryService,
  msg,
  ServiceErrorKind,
} from "../../src/index.ts"
import { failure } from "../fixtures.ts"

const OrderStatus = { draft: "draft", submitted: "submitted", received: "received", cancelled: "cancelled" } as const

const purchaseOrder = z.object({
  id: z.number(),
  number: z.string(),
  status: z.enum(OrderStatus),
  ownerId: z.number(),
  reason: z.string().optional(),
})
type PurchaseOrder = z.infer<typeof purchaseOrder>

const Op = { read: "read", write: "write", receive: "receive" } as const
const permissions = definePermissions({
  operations: Op,
  uses: {},
  roles: (claims: { role: string }) => claims.role,
  rules: {
    roles: {
      manager: { read: true, write: true, receive: true },
      clerk: { read: true, write: true, receive: () => ({ allowed: false, reason: "Managers receive orders." }) },
    },
  },
})

const locale = defineLocale("es", {
  base: es,
  messages: {
    resources: {
      "purchase-orders": {
        values: {
          status: { draft: "Borrador", submitted: "Enviado", received: "Recibido", cancelled: "Cancelado" },
        },
        actions: { submit: "Enviar", cancel: "Cancelar el pedido" },
      },
    },
  },
})

const orderStatus = defineValues(OrderStatus, {
  messages: "resources.purchase-orders.values.status",
  tones: { draft: "neutral", submitted: "info", received: "success", cancelled: "destructive" },
})

function setup(rows: PurchaseOrder[] = []) {
  const service = memoryService<PurchaseOrder, number>(purchaseOrder, { rows })
  const orders = defineResource<PurchaseOrder>()({ key: "purchase-orders", schema: purchaseOrder, service })
  const workflow = defineWorkflow({
    resource: orders,
    field: "status",
    states: orderStatus,
    final: [OrderStatus.received, OrderStatus.cancelled],
    transitions: {
      submit: { from: [OrderStatus.draft], to: OrderStatus.submitted, requires: Op.write },
      receive: { from: [OrderStatus.submitted], to: OrderStatus.received, requires: Op.receive },
      cancel: {
        from: [OrderStatus.draft, OrderStatus.submitted],
        to: OrderStatus.cancelled,
        requires: Op.write,
        confirm: { tone: "destructive" },
        input: z.object({ reason: z.string().min(3) }),
        when: (row, session) =>
          row.status === OrderStatus.draft ||
          (isRecord(session?.user) && session.user.id === row.ownerId) || {
            allowed: false,
            reason: msg("purchaseOrders.ownerOnly"),
          },
        run: (row, input, context) =>
          service.update(row.id, { status: OrderStatus.cancelled, reason: input.reason }, context),
      },
    },
  })
  return { service, orders, workflow }
}

const order = (status: PurchaseOrder["status"], id = 1): PurchaseOrder => ({
  id,
  number: `PO-${String(id)}`,
  status,
  ownerId: 7,
})

const row = (value: PurchaseOrder) => ({ kind: ActionTargetKind.row, row: value }) as const

const manager = permissions.session({ user: { id: 7 }, claims: { role: "manager" } })
const clerk = permissions.session({ user: { id: 8 }, claims: { role: "clerk" } })

describe("defineWorkflow", () => {
  test("makes one real action per transition, named by the resource", () => {
    const { workflow } = setup()
    expect(workflow.actions.submit.id).toBe("purchase-orders.submit")
    expect(workflow.actions.cancel.destructive).toBe(true)
    expect(workflow.actions.cancel.options.input).toBeDefined()
    expect(workflow.actions.submit.scopes).toEqual([ActionScope.row])
    expect(workflow.move.id).toBe("purchase-orders.setStatus")
    expect(workflow.all().map((action) => action.id)).toEqual([
      "purchase-orders.submit",
      "purchase-orders.receive",
      "purchase-orders.cancel",
      "purchase-orders.setStatus",
    ])
  })

  test("labels come from the catalog, else 'Move to <state>'", () => {
    const { workflow } = setup()
    const local = workflow.in(locale)
    expect(local.actions.submit.label).toBe("Enviar")
    expect(local.actions.receive.label).toBe("Pasar a Recibido")
    expect(workflow.actions.receive.label).toBe("Move to received")
    expect(local.move.label).toBe("Cambiar estado")
    expect(workflow.in(locale)).toBe(local)
  })

  test("refuses a transition from the wrong state with the states' labels", () => {
    const { workflow } = setup()
    const local = workflow.in(locale)
    expect(local.actions.receive.check(row(order(OrderStatus.draft)), manager)).toEqual({
      allowed: false,
      reason: "Pasar a Recibido requiere Enviado y está en Borrador.",
    })
    expect(local.actions.cancel.check(row(order(OrderStatus.received)), manager)).toEqual({
      allowed: false,
      reason: "Recibido es un estado final.",
    })
    const english = workflow.in(defineLocale("en", { base: en }))
    expect(english.actions.cancel.check(row(order(OrderStatus.received)), manager)).toMatchObject({
      reason: "received is a final status.",
    })
    expect(workflow.actions.submit.check(row(order(OrderStatus.submitted)), manager)).toEqual({
      allowed: false,
      reason: "Move to submitted needs draft, and this is submitted.",
    })
  })

  test("asks the session for the transition's operation and the guard with the session", () => {
    const { workflow } = setup()
    const submitted = order(OrderStatus.submitted)
    expect(workflow.actions.receive.check(row(submitted), clerk)).toEqual({
      allowed: false,
      reason: "Managers receive orders.",
    })
    expect(workflow.actions.receive.check(row(submitted), manager)).toBe(true)
    expect(workflow.actions.cancel.check(row(submitted), clerk)).toEqual({
      allowed: false,
      reason: "purchaseOrders.ownerOnly",
    })
    expect(workflow.actions.cancel.check(row(order(OrderStatus.draft)), clerk)).toBe(true)
  })

  test("steps lists the transitions leaving the state, each allowed or with why", () => {
    const { workflow } = setup()
    const steps = workflow.in(locale).steps(order(OrderStatus.submitted), clerk, "Sin permiso")
    expect(steps.map((step) => [step.id, step.to, step.toLabel, step.tone, step.reason, step.asks])).toEqual([
      ["receive", "received", "Recibido", "success", "Managers receive orders.", false],
      ["cancel", "cancelled", "Cancelado", "destructive", "purchaseOrders.ownerOnly", true],
    ])
    expect(workflow.steps(order(OrderStatus.cancelled), manager)).toEqual([])
    expect(workflow.label(order(OrderStatus.draft))).toBe("draft")
    expect(workflow.in(locale).label(order(OrderStatus.draft))).toBe("Borrador")
    expect(workflow.tone(order(OrderStatus.submitted))).toBe("info")
    expect(workflow.is(order(OrderStatus.draft), OrderStatus.draft)).toBe(true)
  })

  test("runs the default write with the row's version, and its own run with the input", async () => {
    const { workflow, service } = setup([order(OrderStatus.draft, 1), order(OrderStatus.submitted, 2)])
    const [draft, submitted] = service.rows()
    await workflow.actions.submit.execute(row(draft!), undefined, { session: manager })
    expect(service.rows()[0]!.status).toBe(OrderStatus.submitted)
    await workflow.actions.cancel.execute(row(submitted!), { reason: "Duplicated" }, { session: manager })
    expect(service.rows()[1]).toMatchObject({ status: OrderStatus.cancelled, reason: "Duplicated" })
    const error = await failure(workflow.actions.cancel.parseInput({ reason: "x" }))
    expect(error).toMatchObject({ kind: ServiceErrorKind.validation })
    expect(workflow.actions.submit.options.optimistic?.(draft!, undefined)).toMatchObject({
      status: OrderStatus.submitted,
    })
  })

  test("move finds the transition by its target, refuses an impossible one and validates its input", async () => {
    const { workflow, service } = setup([order(OrderStatus.submitted, 1)])
    const [submitted] = service.rows()
    expect(workflow.canMove(submitted!, OrderStatus.received, manager)).toBe(true)
    expect(workflow.canMove(submitted!, OrderStatus.received, clerk)).toEqual({
      allowed: false,
      reason: "Managers receive orders.",
    })
    expect(workflow.in(locale).canMove(submitted!, OrderStatus.draft, manager)).toEqual({
      allowed: false,
      reason: "No puede pasar de Enviado a Borrador.",
    })
    expect(workflow.canMove(submitted!, OrderStatus.submitted, manager)).toMatchObject({
      reason: "It's already submitted.",
    })
    expect(workflow.canMove(submitted!, "lost", manager)).toMatchObject({ reason: "There's no status lost." })
    const refused = await workflow.move
      .execute(row(submitted!), { to: OrderStatus.draft }, { session: manager })
      .catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(AppActionRefusedError)
    expect(String(refused)).toContain("[unavailable:purchase-orders.setStatus]")
    const invalid = await failure(
      workflow.move.execute(row(submitted!), { to: OrderStatus.cancelled, reason: "" }, { session: manager }),
    )
    expect(invalid).toMatchObject({ kind: ServiceErrorKind.validation })
    await workflow.move.execute(
      row(submitted!),
      { to: OrderStatus.cancelled, reason: "Wrong supplier" },
      {
        session: manager,
      },
    )
    expect(service.rows()[0]).toMatchObject({ status: OrderStatus.cancelled, reason: "Wrong supplier" })
    expect(workflow.move.check(row(service.rows()[0]!), manager)).toEqual({
      allowed: false,
      reason: "cancelled is a final status.",
    })
  })

  test("without transitions, every state goes to every other one, and final states to none", () => {
    const TaskStatus = { todo: "todo", doing: "doing", done: "done", archived: "archived" } as const
    const task = z.object({ id: z.number(), status: z.enum(TaskStatus) })
    const tasks = defineResource<z.infer<typeof task>>()({
      key: "tasks",
      schema: task,
      service: memoryService<z.infer<typeof task>, number>(task, { rows: [] }),
    })
    const board = defineWorkflow({
      resource: tasks,
      field: "status",
      states: defineValues(TaskStatus),
      final: [TaskStatus.archived],
    })
    const doing = { id: 1, status: TaskStatus.doing }
    expect(board.steps(doing).map((step) => step.to)).toEqual([TaskStatus.todo, TaskStatus.done, TaskStatus.archived])
    expect(board.actions.done.id).toBe("tasks.done")
    expect(board.canMove({ id: 2, status: TaskStatus.archived }, TaskStatus.todo)).toMatchObject({
      reason: "archived is a final status.",
    })
    expect(board.canMove(doing, TaskStatus.done, createSession({ user: null }))).toBe(true)
  })
})

describe("the workflow's check context", () => {
  test("steps and checkMove take { session, notAllowed }; the positional forms and canMove still answer the same", () => {
    const { workflow } = setup()
    const submitted = order(OrderStatus.submitted)
    const local = workflow.in(locale)
    expect(local.steps(submitted, { session: clerk, notAllowed: "Sin permiso" })).toEqual(
      local.steps(submitted, clerk, "Sin permiso"),
    )
    expect(workflow.checkMove(submitted, OrderStatus.received, { session: clerk })).toEqual({
      allowed: false,
      reason: "Managers receive orders.",
    })
    expect(workflow.checkMove(submitted, OrderStatus.received, { session: manager })).toBe(true)
    expect(workflow.canMove(submitted, OrderStatus.received, clerk)).toEqual(
      workflow.checkMove(submitted, OrderStatus.received, { session: clerk }),
    )
    expect(local.checkMove(submitted, OrderStatus.draft)).toEqual({
      allowed: false,
      reason: "No puede pasar de Enviado a Borrador.",
    })
  })
})

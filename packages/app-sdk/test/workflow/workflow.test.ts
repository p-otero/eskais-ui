import { runGoverned } from "../../src/action/governed.ts"
import { describe, expect, test } from "vitest"
import { z } from "zod"

import en from "../../locales/en.json"
import es from "../../locales/es.json"
import {
  ActionScope,
  choiceField,
  createSession,
  data,
  defineApp,
  defineLocale,
  defineResource,
  defineValues,
  memoryService,
  msg,
  numberField,
  ServiceErrorKind,
  TargetKind,
  textField,
  translate,
} from "../../src/index.ts"
import { ActionRefusedError } from "../../src/index.ts"
import { checkAction, isRecord } from "../../src/entry/blocks.ts"
import { defineWorkflow } from "../../src/entry/features.ts"
import { failure } from "../fixtures.ts"
import { allowed, denied } from "../decisions.ts"

const OrderStatus = { draft: "draft", submitted: "submitted", received: "received", cancelled: "cancelled" } as const

const purchaseOrder = z.object({
  id: z.number(),
  number: z.string(),
  status: z.enum(OrderStatus),
  ownerId: z.number(),
  reason: z.string().optional(),
})
type PurchaseOrder = z.infer<typeof purchaseOrder>

const Op = { write: "purchase-orders.write", receive: "purchase-orders.receive" } as const

const orderStatus = defineValues({
  draft: { label: "draft", tone: "neutral" },
  submitted: { label: "submitted", tone: "info" },
  received: { label: "received", tone: "success" },
  cancelled: { label: "cancelled", tone: "destructive" },
})

const orderFields = {
  id: data(z.number()),
  number: textField(),
  status: choiceField(orderStatus, { required: true }),
  ownerId: numberField({ required: true }),
  reason: textField(),
}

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
  words: {
    "purchase-orders": () =>
      Promise.resolve({
        default: [
          translate(orderStatus, "es", {
            draft: "Borrador",
            submitted: "Enviado",
            received: "Recibido",
            cancelled: "Cancelado",
          }),
        ],
      }),
  },
})
await locale.scopes!.load()

function setup(rows: PurchaseOrder[] = []) {
  const service = memoryService<PurchaseOrder, number>(purchaseOrder, { rows })
  const orders = defineResource<PurchaseOrder>()("purchase-orders", {
    one: "Purchase order",
    other: "Purchase orders",
    schema: purchaseOrder,
    service,
    title: (row) => row.number,
    fields: orderFields,
  })
  const workflow = defineWorkflow({
    resource: orders,
    field: "status",
    states: orderStatus,
    final: [OrderStatus.received, OrderStatus.cancelled],
    transitions: {
      submit: { from: [OrderStatus.draft], to: OrderStatus.submitted, can: ({ has }) => has(Op.write) },
      receive: {
        from: [OrderStatus.submitted],
        to: OrderStatus.received,
        can: ({ has }) => has(Op.receive) || { allowed: false, reason: "Managers receive orders." },
      },
      cancel: {
        from: [OrderStatus.draft, OrderStatus.submitted],
        to: OrderStatus.cancelled,
        confirm: { tone: "destructive" },
        input: { reason: textField({ required: true, minLength: 3 }) },
        can: ({ has, user, row }) =>
          has(Op.write) &&
          (row.status === OrderStatus.draft ||
            (isRecord(user) && user.id === row.ownerId) || {
              allowed: false,
              reason: msg("purchaseOrders.ownerOnly"),
            }),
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

const row = (value: PurchaseOrder) => ({ kind: TargetKind.row, row: value }) as const

const defined = setup()
const app = defineApp({
  resources: [defined.orders],
  actions: defined.workflow.all(),
  permissions: Op,
})
const manager = app.as({ id: 7, permissions: [Op.write, Op.receive] })
const clerk = app.as({ id: 8, permissions: [Op.write] })

describe("defineWorkflow", () => {
  test("makes one real action per transition, named by the resource", () => {
    const { workflow } = setup()
    expect(workflow.actions.submit.id).toBe("purchase-orders.submit")
    expect(workflow.actions.cancel.destructive).toBe(true)
    expect(workflow.actions.cancel.options.input).toBeDefined()
    expect(workflow.actions.submit.scope).toBe(ActionScope.row)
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
    expect(checkAction(local.actions.receive, row(order(OrderStatus.draft)), { session: manager })).toEqual(
      denied("Pasar a Recibido requiere Enviado y está en Borrador."),
    )
    expect(checkAction(local.actions.cancel, row(order(OrderStatus.received)), { session: manager })).toEqual(
      denied("Recibido es un estado final."),
    )
    const english = workflow.in(defineLocale("en", { base: en }))
    expect(checkAction(english.actions.cancel, row(order(OrderStatus.received)), { session: manager })).toMatchObject({
      reason: "received is a final status.",
    })
    expect(checkAction(workflow.actions.submit, row(order(OrderStatus.submitted)), { session: manager })).toEqual(
      denied("Move to submitted needs draft, and this is submitted."),
    )
  })

  test("asks the transition's can with the person's permissions, the person and the row", () => {
    const { workflow } = setup()
    const submitted = order(OrderStatus.submitted)
    expect(checkAction(workflow.actions.receive, row(submitted), { session: clerk })).toEqual(
      denied("Managers receive orders."),
    )
    expect(checkAction(workflow.actions.receive, row(submitted), { session: manager })).toEqual(allowed)
    expect(checkAction(workflow.actions.cancel, row(submitted), { session: clerk })).toEqual(
      denied("purchaseOrders.ownerOnly", { rule: "purchase-orders.cancel:can" }),
    )
    expect(checkAction(workflow.actions.cancel, row(order(OrderStatus.draft)), { session: clerk })).toEqual(allowed)
  })

  test("steps lists the transitions leaving the state, each allowed or with why", () => {
    const { workflow } = setup()
    const steps = workflow.in(locale).steps(order(OrderStatus.submitted), { session: clerk, notAllowed: "Sin permiso" })
    expect(steps.map((step) => [step.id, step.to, step.toLabel, step.tone, step.reason, step.asks])).toEqual([
      ["receive", "received", "Recibido", "success", "Managers receive orders.", false],
      ["cancel", "cancelled", "Cancelado", "destructive", "purchaseOrders.ownerOnly", true],
    ])
    expect(workflow.steps(order(OrderStatus.cancelled), { session: manager })).toEqual([])
    expect(workflow.label(order(OrderStatus.draft))).toBe("draft")
    expect(workflow.in(locale).label(order(OrderStatus.draft))).toBe("Borrador")
    expect(workflow.tone(order(OrderStatus.submitted))).toBe("info")
    expect(workflow.is(order(OrderStatus.draft), OrderStatus.draft)).toBe(true)
  })

  test("runs the default write with the row's version, and its own run with the input", async () => {
    const { workflow, service } = setup([order(OrderStatus.draft, 1), order(OrderStatus.submitted, 2)])
    const [draft, submitted] = service.rows()
    await runGoverned(workflow.actions.submit, row(draft!), undefined, { session: manager })
    expect(service.rows()[0]!.status).toBe(OrderStatus.submitted)
    await runGoverned(workflow.actions.cancel, row(submitted!), { reason: "Duplicated" }, { session: manager })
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
    expect(workflow.checkMove(submitted!, OrderStatus.received, { session: manager })).toEqual(allowed)
    expect(workflow.checkMove(submitted!, OrderStatus.received, { session: clerk })).toEqual(
      denied("Managers receive orders."),
    )
    expect(workflow.in(locale).checkMove(submitted!, OrderStatus.draft, { session: manager })).toEqual(
      denied("No puede pasar de Enviado a Borrador."),
    )
    expect(workflow.checkMove(submitted!, OrderStatus.submitted, { session: manager })).toMatchObject({
      reason: "It's already submitted.",
    })
    expect(workflow.checkMove(submitted!, "lost", { session: manager })).toMatchObject({
      reason: "There's no status lost.",
    })
    const refused = await runGoverned(
      workflow.move,
      row(submitted!),
      { to: OrderStatus.draft },
      { session: manager },
    ).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(ActionRefusedError)
    expect(String(refused)).toContain("[unavailable:purchase-orders.setStatus]")
    const invalid = await failure(
      runGoverned(workflow.move, row(submitted!), { to: OrderStatus.cancelled, reason: "" }, { session: manager }),
    )
    expect(invalid).toMatchObject({ kind: ServiceErrorKind.validation })
    await runGoverned(
      workflow.move,
      row(submitted!),
      { to: OrderStatus.cancelled, reason: "Wrong supplier" },
      {
        session: manager,
      },
    )
    expect(service.rows()[0]).toMatchObject({ status: OrderStatus.cancelled, reason: "Wrong supplier" })
    expect(checkAction(workflow.move, row(service.rows()[0]!), { session: manager })).toEqual(
      denied("cancelled is a final status."),
    )
  })

  test("without transitions, every state goes to every other one, and final states to none", () => {
    const TaskStatus = { todo: "todo", doing: "doing", done: "done", archived: "archived" } as const
    const task = z.object({ id: z.number(), status: z.enum(TaskStatus) })
    const taskStatus = defineValues({ todo: "Todo", doing: "Doing", done: "Done", archived: "Archived" })
    const tasks = defineResource("tasks", {
      one: "Task",
      other: "Tasks",
      service: memoryService<z.infer<typeof task>, number>(task, { rows: [] }),
      title: ({ id }) => String(id),
      fields: {
        id: data(z.number()),
        status: choiceField(taskStatus, { required: true }),
      },
    })
    const board = defineWorkflow({
      resource: tasks,
      field: "status",
      states: taskStatus,
      final: [TaskStatus.archived],
    })
    const doing = { id: 1, status: TaskStatus.doing }
    expect(board.steps(doing).map((step) => step.to)).toEqual([TaskStatus.todo, TaskStatus.done, TaskStatus.archived])
    expect(board.actions.done.id).toBe("tasks.done")
    expect(board.checkMove({ id: 2, status: TaskStatus.archived }, TaskStatus.todo)).toMatchObject({
      reason: "Archived is a final status.",
    })
    expect(board.checkMove(doing, TaskStatus.done, { session: createSession({ user: null }) })).toEqual(allowed)
  })
})

describe("a workflow's requests", () => {
  const sent: [path: string, body: unknown][] = []
  const answer = (path: string, status: string) => (body: unknown) => {
    sent.push([path, body])
    return { status }
  }
  const service = memoryService<PurchaseOrder, number>(purchaseOrder, {
    rows: [{ id: 1, number: "PO-1", status: "draft", ownerId: 1 }],
    requests: {
      "{id}/submit": answer("submit", "submitted"),
      "{id}/cancel": answer("cancel", "cancelled"),
      "{id}/receive": answer("receive", "received"),
    },
  })
  const orders = defineResource<PurchaseOrder>()("purchase-orders", {
    one: "Purchase order",
    other: "Purchase orders",
    schema: purchaseOrder,
    service,
    title: ({ number }) => number,
    fields: orderFields,
  })
  const workflow = defineWorkflow({
    resource: orders,
    field: "status",
    states: orderStatus,
    transitions: {
      submit: { from: ["draft"], to: "submitted", request: { path: "{id}/submit" } },
      receive: {
        from: ["submitted"],
        to: "received",
        request: { path: "{id}/receive", body: (_input, call) => ({ state: call.to, order: call.row?.number }) },
      },
      cancel: {
        from: ["draft", "submitted"],
        to: "cancelled",
        input: { reason: textField({ required: true, minLength: 3 }) },
        request: { path: "{id}/cancel", body: { notify: true } },
      },
    },
  })
  const context = { signal: new AbortController().signal, session: createSession({ user: { id: 1 } }) }

  test("each transition sends its own, with its input, and `move` sends the one it reaches", async () => {
    const target = () => ({ kind: TargetKind.row, row: service.rows()[0]! }) as const
    expect(await runGoverned(workflow.actions.submit, target(), undefined, context)).toMatchObject({
      status: "submitted",
    })
    await runGoverned(workflow.move, target(), { to: "received" }, context)
    service.reset()
    await runGoverned(workflow.actions.cancel, target(), { reason: "Too late" }, context)
    expect(sent).toEqual([
      ["submit", {}],
      ["receive", { state: "received", order: "PO-1" }],
      ["cancel", { notify: true, reason: "Too late" }],
    ])
  })

  test("without a run or a request, the input is saved with the state", async () => {
    const plain = memoryService<PurchaseOrder, number>(purchaseOrder, {
      rows: [{ id: 1, number: "PO-1", status: "draft", ownerId: 1 }],
    })
    const held = defineWorkflow({
      resource: defineResource<PurchaseOrder>()("purchase-orders", {
        one: "Purchase order",
        other: "Purchase orders",
        schema: purchaseOrder,
        service: plain,
        title: ({ number }) => number,
        fields: orderFields,
      }),
      field: "status",
      states: orderStatus,
      transitions: {
        cancel: {
          from: ["draft"],
          to: "cancelled",
          input: { reason: textField() },
        },
      },
    })
    const target = { kind: TargetKind.row, row: plain.rows()[0]! } as const
    await runGoverned(held.actions.cancel, target, { reason: "Too late" }, context)
    expect(plain.rows()[0]).toMatchObject({ status: "cancelled", reason: "Too late" })
  })

  test("a transition that opens a dialog leaves the row as it is until it's done", () => {
    const [draft] = service.rows()
    expect(workflow.actions.cancel.options.optimistic).toBeUndefined()
    expect(workflow.actions.submit.options.optimistic?.(draft!, undefined)).toMatchObject({ status: "submitted" })
  })
})

describe("the workflow's check context", () => {
  test("steps and checkMove take { session, notAllowed }", () => {
    const { workflow } = setup()
    const submitted = order(OrderStatus.submitted)
    const local = workflow.in(locale)
    expect(local.steps(submitted, { session: clerk, notAllowed: "Sin permiso" })).toHaveLength(2)
    expect(workflow.checkMove(submitted, OrderStatus.received, { session: clerk })).toEqual(
      denied("Managers receive orders."),
    )
    expect(workflow.checkMove(submitted, OrderStatus.received, { session: manager })).toEqual(allowed)
    expect(local.checkMove(submitted, OrderStatus.draft)).toEqual(denied("No puede pasar de Enviado a Borrador."))
  })
})

const resourceWith = (status: typeof orderFields.status | ReturnType<typeof textField>) =>
  defineResource("stated-orders", {
    one: "Order",
    other: "Orders",
    service: memoryService<PurchaseOrder, number>(purchaseOrder, { rows: [] }),
    title: ({ id }) => String(id),
    fields: { id: data(z.number()), status },
  })

describe("a workflow's states", () => {
  test("are its field's values", () => {
    const workflow = defineWorkflow({ resource: resourceWith(orderFields.status), field: "status" })
    expect(workflow.states).toBe(orderStatus)
    expect(Object.keys(workflow.actions)).toEqual(["draft", "submitted", "received", "cancelled"])
  })

  test("are asked for where the field has none", () => {
    expect(() => defineWorkflow({ resource: resourceWith(textField()), field: "status" })).toThrow("`choice`")
  })
})

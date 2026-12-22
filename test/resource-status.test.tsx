import {
  ColumnKind,
  defineLocale,
  defineResource,
  defineValues,
  memoryRouter,
  memoryService,
  translate,
} from "@eskais/app-sdk"
import { defineWorkflow } from "@eskais/app-sdk/features"
import es from "@eskais/app-sdk/locales/es.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { choice, data, text } from "@/components/ui/fields"
import { NavDialogs } from "@/components/ui/nav-dialogs"
import { ResourceStatus, StatusTransitions, ValueBadge } from "@/components/ui/resource-status"
import { ResourceTable } from "@/components/ui/resource-table"
import { ToastStack } from "@/components/ui/toast"

import { axeViolations } from "./axe"
import { settle } from "./overlay-helpers"

const Permission = { ordersReceive: "orders.receive" } as const

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

beforeEach(() => {
  approve = false
})
afterEach(cleanup)

const OrderStatus = { draft: "draft", submitted: "submitted", received: "received", cancelled: "cancelled" } as const

const purchaseOrder = z.object({
  id: z.number(),
  number: z.string(),
  status: z.enum(OrderStatus),
  reason: z.string().optional(),
})
type PurchaseOrder = z.infer<typeof purchaseOrder>

const orderStatus = defineValues({
  draft: { label: "draft", tone: "neutral" },
  submitted: { label: "submitted", tone: "info" },
  received: { label: "received", tone: "success" },
  cancelled: { label: "cancelled", tone: "destructive" },
})

const locale = defineLocale("es", {
  base: es,
  messages: {
    resources: {
      "purchase-orders": {
        one: "Pedido",
        other: "Pedidos",
        fields: { number: "Número", status: "Estado", reason: "Motivo" },
        values: {
          status: { draft: "Borrador", submitted: "Enviado", received: "Recibido", cancelled: "Cancelado" },
        },
        actions: { submit: "Enviar", receive: "Recibir", cancel: "Cancelar el pedido" },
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

function office(rows: PurchaseOrder[]) {
  const service = memoryService<PurchaseOrder, number>(purchaseOrder, { rows })
  const orders = defineResource<PurchaseOrder>()("purchase-orders", {
    one: "Pedido",
    other: "Pedidos",
    schema: purchaseOrder,
    service,
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: text({ label: "Número" }),
      status: choice(orderStatus, { label: "Estado", required: true }),
      reason: text({ label: "Motivo", column: false }),
    },
    actions: () => workflow.all(),
  })
  const workflow = defineWorkflow({
    resource: orders,
    field: "status",
    states: orderStatus,
    final: [OrderStatus.received, OrderStatus.cancelled],
    transitions: {
      submit: { from: [OrderStatus.draft], to: OrderStatus.submitted, success: "Pedido enviado" },
      receive: {
        from: [OrderStatus.submitted],
        to: OrderStatus.received,
        can: ({ has }) =>
          has(Permission.ordersReceive) || { allowed: false, reason: "Solo un responsable recibe pedidos." },
      },
      cancel: {
        from: [OrderStatus.draft, OrderStatus.submitted],
        to: OrderStatus.cancelled,
        confirm: { tone: "destructive", description: "Cancela el pedido" },
        input: {
          reason: text({ label: "Motivo", required: true, minLength: 3 }),
          code: text({ label: "Código", required: true }),
        },
        // Spec: `code` is optional in `run` and `reason` isn't; `ResourceStatus` takes a workflow with such a rule.
        hidden: { code: (values) => values.reason !== "otro" },
        run: (row, input, context) =>
          service.update(row.id, { status: OrderStatus.cancelled, reason: input.reason }, context),
      },
    },
  })
  return { service, orders, workflow }
}

const clerk = { id: 3 }

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/purchase-orders")} user={clerk} locale={locale}>
      {children}
      <NavDialogs />
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

function tooltipOf(button: HTMLElement) {
  const id = button.getAttribute("aria-describedby") ?? button.getAttribute("aria-labelledby")
  return id ? document.getElementById(id) : null
}

function refOf(component: string, label?: string) {
  const entry = agent
    .snapshot()
    .find((item) => item.component === component && !item.offPage && (label === undefined || item.label === label))
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

describe("ResourceStatus", () => {
  test("shows the state and the transitions that leave it, refused ones off with why", async () => {
    const { workflow, service } = office([{ id: 1, number: "PC-1", status: OrderStatus.submitted }])
    const { container } = render(
      <Layer>
        <ResourceStatus workflow={workflow} row={service.rows()[0]!} />
      </Layer>,
    )
    await settle()
    const group = screen.getByRole("group", { name: "Estado" })
    expect(within(group).getByText("Enviado").closest("[data-slot=status-pill]")?.getAttribute("data-tone")).toBe(
      "info",
    )
    expect(within(group).queryByRole("button", { name: "Enviar" })).toBeNull()
    const receive = within(group).getByRole("button", { name: "Recibir" })
    expect(receive.getAttribute("aria-disabled")).toBe("true")
    expect(tooltipOf(receive)?.textContent).toBe("Solo un responsable recibe pedidos.")
    const pressed = await act(() => agent.act({ steps: [{ ref: "Recibir", action: "press" }] }))
    expect(pressed.ok).toBe(false)
    expect(await axeViolations(container)).toEqual([])
  })

  test("runs a transition and moves on to the next state", async () => {
    const { workflow, service } = office([{ id: 1, number: "PC-1", status: OrderStatus.draft }])
    function Live() {
      return <ResourceStatus workflow={workflow} row={service.rows()[0]!} />
    }
    const view = render(
      <Layer>
        <Live />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }))
    expect(await screen.findByText("Pedido enviado")).toBeTruthy()
    expect(service.rows()[0]!.status).toBe(OrderStatus.submitted)
    view.rerender(
      <Layer>
        <Live />
      </Layer>,
    )
    expect(screen.getByRole("button", { name: "Recibir" })).toBeTruthy()
  })

  test("a transition with input asks for it in a destructive dialog", async () => {
    const { workflow, service } = office([{ id: 1, number: "PC-1", status: OrderStatus.draft }])
    render(
      <Layer>
        <ResourceStatus workflow={workflow} row={service.rows()[0]!} />
      </Layer>,
    )
    const user = userEvent.setup({ delay: null })
    await user.click(screen.getByRole("button", { name: "Cancelar el pedido" }))
    const dialog = await screen.findByRole("dialog")
    const submit = within(dialog).getByRole("button", { name: "Cancelar el pedido" })
    expect(submit.dataset.agentConfirm).toBe("Cancela el pedido")
    await user.type(within(dialog).getByRole("textbox", { name: "Motivo" }), "Proveedor equivocado")
    expect(await axeViolations(dialog)).toEqual([])
    await user.click(submit)
    await waitFor(() =>
      expect(service.rows()[0]).toMatchObject({ status: OrderStatus.cancelled, reason: "Proveedor equivocado" }),
    )
  })

  test("as a menu, lists the transitions and opens a transition's dialog", async () => {
    const { workflow, service } = office([{ id: 1, number: "PC-1", status: OrderStatus.submitted }])
    render(
      <Layer>
        <ResourceStatus workflow={workflow} row={service.rows()[0]!} transitions={StatusTransitions.menu} />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Cambiar estado" }))
    const menu = await screen.findByRole("menu")
    expect(within(menu).getByRole("menuitem", { name: "Recibir" }).getAttribute("aria-disabled")).toBe("true")
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Cancelar el pedido" }))
    expect(await screen.findByRole("dialog")).toBeTruthy()
  })

  test("as a menu, a refused transition says why, and an agent's press on it fails with the reason", async () => {
    const { workflow, service } = office([{ id: 1, number: "PC-1", status: OrderStatus.submitted }])
    render(
      <Layer>
        <ResourceStatus workflow={workflow} row={service.rows()[0]!} transitions={StatusTransitions.menu} />
      </Layer>,
    )
    await settle()
    const pressed = await agent.act({ steps: [{ ref: "Cambiar estado", action: "press", args: ["Recibir"] }] })
    expect(pressed.ok).toBe(false)
    expect(pressed.error?.message).toContain("Solo un responsable recibe pedidos.")
    expect(service.rows()[0]!.status).toBe(OrderStatus.submitted)
    fireEvent.click(screen.getByRole("button", { name: "Cambiar estado" }))
    const receive = within(await screen.findByRole("menu")).getByRole("menuitem", { name: "Recibir" })
    expect(receive.getAttribute("aria-disabled")).toBe("true")
    expect(receive.getAttribute("aria-describedby")).toBeTruthy()
    expect(document.getElementById(receive.getAttribute("aria-describedby")!)?.textContent).toBe(
      "Solo un responsable recibe pedidos.",
    )
  })

  test("as a menu, an agent's press waits for a transition's run and fails with why it didn't run", async () => {
    const { workflow, service } = office([{ id: 1, number: "PC-1", status: OrderStatus.draft }])
    const update = service.update.bind(service)
    let down = true
    service.update = (...args) => (down ? Promise.reject(new Error("El servidor no responde")) : update(...args))
    render(
      <Layer>
        <ResourceStatus workflow={workflow} row={service.rows()[0]!} transitions={StatusTransitions.menu} />
      </Layer>,
    )
    await settle()
    const failed = await agent.act({ steps: [{ ref: "Cambiar estado", action: "press", args: ["Enviar"] }] })
    expect(failed.ok).toBe(false)
    expect(failed.error?.message).toContain("El servidor no responde")
    expect(service.rows()[0]!.status).toBe(OrderStatus.draft)
    down = false
    const sent = await agent.act({ steps: [{ ref: "Cambiar estado", action: "press", args: ["Enviar"] }] })
    expect(sent.ok, sent.error?.message).toBe(true)
    expect(service.rows()[0]!.status).toBe(OrderStatus.submitted)
  })

  test("a final state shows the pill alone, and ValueBadge shows any value", async () => {
    const { workflow, service } = office([{ id: 1, number: "PC-1", status: OrderStatus.received }])
    render(
      <Layer>
        <ResourceStatus workflow={workflow} row={service.rows()[0]!} />
        <ValueBadge values={orderStatus} value={OrderStatus.cancelled} />
      </Layer>,
    )
    expect(within(screen.getByRole("group", { name: "Estado" })).queryAllByRole("button")).toEqual([])
    expect(screen.getByText("Cancelado").closest("[data-slot=status-pill]")?.getAttribute("data-tone")).toBe(
      "destructive",
    )
  })
})

describe("a workflow's actions for agents", () => {
  test("a row's menu: a refused action says why, and a run that fails fails the agent's press", async () => {
    const { orders, workflow, service } = office([
      { id: 1, number: "PC-1", status: OrderStatus.submitted },
      { id: 2, number: "PC-2", status: OrderStatus.draft },
    ])
    const update = service.update.bind(service)
    let down = true
    service.update = (...args) => (down ? Promise.reject(new Error("El servidor no responde")) : update(...args))
    render(
      <Layer>
        <ResourceTable resource={orders} rowActions={workflow.all()} bulkActions={workflow.all()} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Pedidos" })
    await waitFor(() => expect(within(table).getByText("Borrador")).toBeTruthy())
    const refused = await agent.act({ steps: [{ ref: "Acciones de PC-1", action: "press", args: ["Recibir"] }] })
    expect(refused.ok).toBe(false)
    expect(refused.error?.message).toContain("Solo un responsable recibe pedidos.")
    const failed = await agent.act({ steps: [{ ref: "Acciones de PC-2", action: "press", args: ["Enviar"] }] })
    expect(failed.ok).toBe(false)
    expect(failed.error?.message).toContain("El servidor no responde")
    expect(service.rows()[1]!.status).toBe(OrderStatus.draft)
    down = false
    const sent = await agent.act({ steps: [{ ref: "Acciones de PC-2", action: "press", args: ["Enviar"] }] })
    expect(sent.ok, sent.error?.message).toBe(true)
    await waitFor(() => expect(service.rows()[1]!.status).toBe(OrderStatus.submitted))
  })

  test("a table's column takes the values, and agents move a row or are told why not", async () => {
    const { orders, workflow, service } = office([
      { id: 1, number: "PC-1", status: OrderStatus.submitted },
      { id: 2, number: "PC-2", status: OrderStatus.draft },
    ])
    expect(orders.columns()[1]!.kind).toBe(ColumnKind.status)
    render(
      <Layer>
        <ResourceTable resource={orders} rowActions={workflow.all()} bulkActions={workflow.all()} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Pedidos" })
    await waitFor(() => expect(within(table).getByText("Borrador")).toBeTruthy())
    const move = refOf("resource-action", "purchase-orders.setStatus")
    const refused = await agent.act({
      steps: [{ ref: move, action: "run", args: [{ target: { id: 1 }, input: { to: OrderStatus.received } }] }],
    })
    expect(refused.ok).toBe(false)
    expect(refused.error?.message).toContain("Solo un responsable recibe pedidos.")
    const backwards = await agent.act({
      steps: [{ ref: move, action: "run", args: [{ target: { id: 1 }, input: { to: OrderStatus.draft } }] }],
    })
    expect(backwards.error?.message).toContain("No puede pasar de Enviado a Borrador")
    const submitted = await agent.act({
      steps: [{ ref: move, action: "run", args: [{ target: { id: 2 }, input: { to: OrderStatus.submitted } }] }],
    })
    expect(submitted.ok).toBe(true)
    await waitFor(() => expect(service.rows()[1]!.status).toBe(OrderStatus.submitted))
    const cancel = refOf("resource-action", "purchase-orders.cancel")
    const unapproved = await agent.act({
      steps: [{ ref: cancel, action: "run", args: [{ target: { id: 1 }, input: { reason: "Duplicado" } }] }],
    })
    expect(unapproved.ok).toBe(false)
    approve = true
    const withoutReason = await agent.act({
      steps: [{ ref: move, action: "run", args: [{ target: { id: 1 }, input: { to: OrderStatus.cancelled } }] }],
    })
    expect(withoutReason.ok).toBe(false)
    expect(service.rows()[0]!.status).toBe(OrderStatus.submitted)
    const cancelled = await agent.act({
      steps: [{ ref: cancel, action: "run", args: [{ target: { id: 1 }, input: { reason: "Duplicado" } }] }],
    })
    expect(cancelled.ok).toBe(true)
    await waitFor(() => expect(service.rows()[0]).toMatchObject({ status: OrderStatus.cancelled, reason: "Duplicado" }))
  })
})

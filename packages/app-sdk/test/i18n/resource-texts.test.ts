import { describe, expect, test } from "vitest"
import { z } from "zod"

import es from "../../locales/es.json"
import {
  ActionTargetKind,
  belongsTo,
  embeds,
  FieldKind,
  ResourceAction,
  defineAction,
  defineImport,
  defineLocale,
  defineNav,
  FormStage,
  Gender,
  memoryRouter,
  memoryService,
  msg,
  navItem,
  resolveText,
  serviceError,
  ServiceErrorKind,
} from "../../src/index.ts"
import { defineResource } from "../../src/resource/resource.ts"

const OrderStatus = { pending: "pending", paid: "paid" } as const

const order = z.object({
  id: z.number(),
  number: z.string(),
  status: z.enum(OrderStatus),
  customerId: z.number(),
  notes: z.string().optional(),
})
const customer = z.object({ id: z.number(), name: z.string() })

const locale = defineLocale("es", {
  base: es,
  messages: {
    resources: {
      customers: { one: "Cliente", other: "Clientes", fields: { name: "Nombre" } },
      orders: {
        one: "Línea",
        other: "Líneas",
        gender: Gender.feminine,
        fields: { number: "Número", status: "Estado" },
        descriptions: { notes: "Solo para el almacén" },
        values: { status: { pending: "Pendiente", paid: "Pagada" } },
        actions: { cancel: "Cancelar línea" },
        groups: { main: "Datos" },
        tabs: { history: "Historial" },
      },
    },
    orders: { cancelled: "{count, plural, one {# cancelada} other {# canceladas}}" },
  },
})

function resources() {
  const customers = defineResource<z.infer<typeof customer>>()({
    key: "customers",
    service: memoryService(customer, { rows: [{ id: 1, name: "Acme" }] }),
  })
  const orders = defineResource<z.infer<typeof order>>()({
    key: "orders",
    service: memoryService(order, { rows: [] }),
    schema: order,
    relations: { customer: belongsTo(() => customers, { key: "customerId" }) },
    columns: [{ key: "number" }, { key: "status" }, { key: "customer" }, { key: "notes", label: "Notas" }],
    fields: [{ group: "main", fields: [{ key: "number" }, { key: "status" }, { key: "notes" }] }],
    filters: [{ key: "status" }],
    detail: { tabs: [{ id: "history", content: () => null }] },
  })
  return { customers, orders }
}

describe("a resource in a locale", () => {
  test("takes its name, gender, fields and values from resources.<key>", () => {
    const { orders } = resources()
    const shown = orders.in(locale)
    expect(shown.label(1)).toBe("Línea")
    expect(shown.label(2)).toBe("Líneas")
    expect(shown.gender).toBe(Gender.feminine)
    const columns = shown.columns()
    expect(columns.map((column) => column.label)).toEqual(["Número", "Estado", "Cliente", "Notas"])
    expect(columns[1]?.options).toEqual([
      { value: "pending", label: "Pendiente" },
      { value: "paid", label: "Pagada" },
    ])
    const fields = shown.fields(FormStage.create)
    expect(fields.map((field) => [field.label, field.group])).toEqual([
      ["Número", "Datos"],
      ["Estado", "Datos"],
      ["Notas", "Datos"],
    ])
    expect(fields.find((field) => field.key === "notes")?.description).toBe("Solo para el almacén")
    expect(shown.filters()[0]?.label).toBe("Estado")
    expect(shown.detail.tabs[0]?.label).toBe("Historial")
  })

  test("words a field by the resource's key, then its schema's title, then the shared fields.<field>, then the key", () => {
    const row = z.object({
      id: z.number(),
      name: z.string(),
      status: z.string(),
      code: z.string().meta({ title: "Referencia" }),
      updatedAt: z.string(),
      sku: z.string(),
    })
    const products = defineResource<z.infer<typeof row>>()({
      key: "products",
      service: memoryService(row, { rows: [] }),
      schema: row,
      filters: [{ key: "status" }, { key: "code" }],
    })
    const shown = products.in(
      defineLocale("es", {
        base: locale,
        messages: {
          fields: { updatedAt: "Última edición" },
          resources: { products: { fields: { name: "Producto" } } },
        },
      }),
    )
    const labels = ["Producto", "Estado", "Referencia", "Última edición", "sku"]
    expect(shown.columns().map((column) => column.label)).toEqual(labels)
    expect(shown.fields(FormStage.create).map((field) => field.label)).toEqual(labels)
    expect(shown.filters().map((filter) => filter.label)).toEqual(["Estado", "Referencia"])
    expect(shown.fieldLabel("status")).toBe("Estado")
    expect(products.in(defineLocale("es", { messages: {} })).columns()[1]?.label).toBe("status")
  })

  test("is cached per locale, keeps the definition's data and goes back with in(undefined)", () => {
    const { orders } = resources()
    expect(orders.in(locale)).toBe(orders.in(locale))
    expect(orders.in(locale).queryKey).toBe(orders.queryKey)
    expect(orders.in(locale).in(undefined)).toBe(orders)
    expect(orders.label(1)).toBe("orders")
    expect(orders.columns()[0]?.label).toBe("number")
  })

  test("lets the definition's own text win, as a string, a message or a function of t", () => {
    const { customers } = resources()
    const own = defineResource<z.infer<typeof customer>>()({
      key: "customers",
      label: { one: "Cuenta", other: msg("resources.customers.other") },
      service: customers.service,
      columns: [{ key: "name", label: (t) => `${t("resources.customers.fields.name")}!` }],
    }).in(locale)
    expect(own.label(1)).toBe("Cuenta")
    expect(own.label(2)).toBe("Clientes")
    expect(own.columns()[0]?.label).toBe("Nombre!")
  })

  test("words its actions from resources.<key>.actions, and toasts from a message", () => {
    const { orders } = resources()
    const cancel = defineAction({
      id: "orders.cancel",
      resource: orders,
      run: () => Promise.resolve(),
      success: msg("orders.cancelled"),
    })
    expect(cancel.label).toBe("orders.cancel")
    expect(cancel.in(locale).label).toBe("Cancelar línea")
    expect(cancel.in(locale).successText(undefined, 2)).toBe("2 canceladas")
    expect(cancel.in(locale)).toBe(cancel.in(locale))
  })

  test("words a result in the reader's language when success and failure return a message", () => {
    const { orders } = resources()
    const worded = defineLocale("es", {
      base: locale,
      messages: { orders: { issued: "Factura {number} emitida ({count})", refused: "No se emitió: {reason}" } },
    })
    const issue = defineAction<unknown, void, { number: string }>({
      id: "orders.issue",
      resource: orders,
      run: () => Promise.resolve({ number: "INV-7" }),
      success: (result) => msg("orders.issued", { number: result.number }),
      failure: (error) => msg("orders.refused", { reason: error.message }),
    })
    expect(issue.in(worded).successText({ number: "INV-7" }, 1)).toBe("Factura INV-7 emitida (1)")
    expect(issue.successText({ number: "INV-7" }, 1)).toBe("orders.issued")
    expect(issue.in(worded).failureText(serviceError(ServiceErrorKind.server, "sin conexión"))).toBe(
      "No se emitió: sin conexión",
    )
  })

  test("words a refusal's reason given as a message, for people and agents", () => {
    const paid = defineResource<{ id: number; paid: boolean }>()({
      key: "orders",
      service: memoryService(z.object({ id: z.number(), paid: z.boolean() }), { rows: [] }),
      can: (_action, row) => (row?.paid === true ? { allowed: false, reason: msg("orders.paid") } : true),
    })
    const spanish = defineLocale("es", { base: locale, messages: { orders: { paid: "Ya está pagado." } } })
    const row = { id: 1, paid: true }
    expect(paid.in(spanish).check(ResourceAction.update, row)).toEqual({ allowed: false, reason: "Ya está pagado." })
    expect(paid.check(ResourceAction.update, row)).toEqual({ allowed: false, reason: "orders.paid" })
    const refund = defineAction<{ id: number; paid: boolean }>({
      id: "orders.refund",
      can: (refunded) => (refunded?.paid === true ? true : { allowed: false, reason: msg("orders.paid") }),
      run: () => Promise.resolve(),
    })
    expect(refund.in(spanish).check({ kind: ActionTargetKind.row, row: { id: 2, paid: false } })).toEqual({
      allowed: false,
      reason: "Ya está pagado.",
    })
  })

  test("labels a subdocument and its fields from one nested entry", () => {
    const address = z.object({ city: z.string() })
    const shipped = defineResource<{ id: number; shipping: { city: string } }>()({
      key: "shipments",
      service: memoryService(z.object({ id: z.number(), shipping: address }), { rows: [] }),
      schema: z.object({ id: z.number(), shipping: address }),
      relations: { shipping: embeds(address) },
    })
    const spanish = defineLocale("es", {
      base: locale,
      messages: { resources: { shipments: { fields: { shipping: { label: "Envío", city: "Ciudad" } } } } },
    })
    const field = shipped
      .in(spanish)
      .fields(FormStage.create)
      .find((entry) => entry.kind === FieldKind.object)
    expect(field?.label).toBe("Envío")
    expect(field?.fields?.map((child) => child.label)).toEqual(["Ciudad"])
    expect(shipped.in(spanish).fieldLabel("shipping.city")).toBe("Ciudad")
  })

  test("pairs a CSV's columns with the fields' labels in the locale", () => {
    const { orders } = resources()
    expect(defineImport(orders).match(["Número", "Estado"], locale)).toEqual({ Número: "number", Estado: "status" })
    expect(defineImport(orders).match(["Número"])).toEqual({ Número: undefined })
  })

  test("names nav items from the resource in the locale", () => {
    const { orders } = resources()
    const nav = defineNav({ router: memoryRouter("/orders/7"), items: [navItem(orders)] })
    expect(resolveText(nav.find("orders")?.label, locale)).toBe("Líneas")
    expect(nav.documentTitle("/orders", locale)).toBe("Líneas")
  })
})

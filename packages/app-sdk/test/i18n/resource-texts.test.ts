import { describe, expect, test } from "vitest"
import { z } from "zod"

import es from "../../locales/es.json"
import {
  belongsTo,
  defineAction,
  defineLocale,
  defineNav,
  FormStage,
  Gender,
  memoryRouter,
  memoryService,
  msg,
  navItem,
  resolveText,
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
      ["notes", "Datos"],
    ])
    expect(fields.find((field) => field.key === "notes")?.description).toBe("Solo para el almacén")
    expect(shown.filters()[0]?.label).toBe("Estado")
    expect(shown.detail.tabs[0]?.label).toBe("Historial")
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

  test("names nav items from the resource in the locale", () => {
    const { orders } = resources()
    const nav = defineNav({ router: memoryRouter("/orders/7"), items: [navItem(orders)] })
    expect(resolveText(nav.find("orders")?.label, locale)).toBe("Líneas")
    expect(nav.documentTitle("/orders", locale)).toBe("Líneas")
  })
})

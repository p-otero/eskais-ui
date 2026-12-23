import { z } from "zod"

import { checkAction } from "../../src/entry/blocks.ts"
import { noScreen } from "../../src/action/action-outcome.ts"
import { describe, expect, test } from "vitest"

import es from "../../locales/es.json"
import {
  choiceField,
  data,
  defineAction,
  defineErrors,
  defineLocale,
  defineNav,
  defineValues,
  FieldKind,
  flagField,
  FormStage,
  groupField,
  memoryRouter,
  memoryService,
  msg,
  navItem,
  relationField,
  resolveText,
  ResourceAction,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  TargetKind,
  textField,
  type Locale,
} from "../../src/index.ts"
import { defineImport } from "../../src/entry/files.ts"
import { Gender } from "../../src/i18n/messages.ts"
import { defineResource } from "../../src/resource/define-resource.ts"
import { denied } from "../decisions.ts"

const screen = { row: undefined, input: undefined, ...noScreen("orders") }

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
  const customers = defineResource<z.infer<typeof customer>>()("customers", {
    one: "Customer",
    other: "Customers",
    service: memoryService(customer, { rows: [{ id: 1, name: "Acme" }] }),
    title: (record) => record.name,
    fields: {
      id: data(z.number()),
      name: textField(),
    },
  })
  const orders = defineResource<z.infer<typeof order>>()("orders", {
    one: "Order",
    other: "Orders",
    schema: order,
    service: memoryService(order, { rows: [] }),
    title: (record) => record.number,
    fields: {
      id: data(z.number()),
      number: textField(),
      status: choiceField(defineValues({ pending: "Pending", paid: "Paid" }), { required: true, filter: true }),
      customerId: relationField(() => customers, { readOnly: true, show: "name", load: true }),
      notes: textField(),
    },
    groups: [{ id: "main", fields: ["number", "status", "notes"] }],
    detail: { tabs: [{ id: "history", content: () => null }] },
  })
  return { customers, orders }
}

const unpaid = ({ row }: { row: { paid: boolean } | undefined }) =>
  row?.paid !== true || { allowed: false as const, reason: msg("orders.paid") }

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
    const fields = shown.formFields(FormStage.create)
    expect(fields.map((field) => [field.label, field.group])).toEqual([
      ["Número", "Datos"],
      ["Estado", "Datos"],
      ["Notas", "Datos"],
    ])
    expect(fields.find((field) => field.key === "notes")?.description).toBe("Solo para el almacén")
    expect(shown.filters()[0]?.label).toBe("Estado")
    expect(shown.detail.tabs[0]?.label).toBe("Historial")
  })

  test("words a field by the resource's key, then its own label, then the shared fields.<field>, then the key", () => {
    const row = z.object({
      id: z.number(),
      name: z.string(),
      status: z.string(),
      code: z.string().meta({ title: "Referencia" }),
      updatedAt: z.string(),
      sku: z.string(),
    })
    const products = defineResource("products", {
      one: "Product",
      other: "Products",
      service: memoryService(row, { rows: [] }),
      title: (record) => record.name,
      fields: {
        id: data(z.number()),
        name: textField({ label: "Name of the product" }),
        status: textField({ filter: true }),
        code: textField({ label: "Referencia", filter: true }),
        updatedAt: textField(),
        sku: textField(),
      },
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
    const labels = ["Producto", "Estado", "Referencia", "Última edición", "Sku"]
    expect(shown.columns().map((column) => column.label)).toEqual(labels)
    expect(shown.formFields(FormStage.create).map((field) => field.label)).toEqual(labels)
    expect(shown.filters().map((filter) => filter.label)).toEqual(["Estado", "Referencia"])
    expect(shown.fieldLabel("status")).toBe("Estado")
    expect(products.in(defineLocale("es", { messages: {} })).columns()[1]?.label).toBe("Status")
  })

  test("is cached per locale, keeps the definition's data and goes back with in(undefined)", () => {
    const { orders } = resources()
    expect(orders.in(locale)).toBe(orders.in(locale))
    expect(orders.in(locale).queryKey).toBe(orders.queryKey)
    expect(orders.in(locale).in(undefined)).toBe(orders)
    expect(orders.label(1)).toBe("Order")
    expect(orders.columns()[0]?.label).toBe("Number")
  })

  test("a translation goes before a plain text, never before a message or a function of t", () => {
    const accounts = defineResource("accounts", {
      one: "Account",
      other: msg("ledger.accounts"),
      service: memoryService(customer, { rows: [] }),
      title: (record) => record.name,
      fields: {
        id: data(z.number()),
        name: textField({ label: (t) => `${t("resources.customers.fields.name")}!` }),
      },
    })
    const wordsIn = (shown: Locale) => {
      const local = accounts.in(shown)
      return [local.label(1), local.label(2), local.columns()[0]?.label]
    }
    const untranslated = defineLocale("es", { base: locale, messages: { ledger: { accounts: "Cuentas" } } })
    expect(wordsIn(untranslated)).toEqual(["Account", "Cuentas", "Nombre!"])
    const translated = defineLocale("es", {
      base: untranslated,
      messages: { resources: { accounts: { one: "Cuenta", other: "Cuentas abiertas", fields: { name: "Titular" } } } },
    })
    expect(wordsIn(translated)).toEqual(["Cuenta", "Cuentas", "Nombre!"])
  })

  test("words its actions from resources.<key>.actions, and toasts from a message", () => {
    const { orders } = resources()
    const cancel = defineAction(orders, {
      id: "orders.cancel",
      run: () => Promise.resolve(),
      success: msg("orders.cancelled"),
    })
    expect(cancel.label).toBe("orders.cancel")
    expect(cancel.in(locale).label).toBe("Cancelar línea")
    expect(cancel.in(locale).successWords(undefined, { ...screen, count: 2 })).toBe("2 canceladas")
    expect(cancel.in(locale)).toBe(cancel.in(locale))
  })

  test("words a result in the reader's language when success and error return a message", () => {
    const { orders } = resources()
    const worded = defineLocale("es", {
      base: locale,
      messages: { orders: { issued: "Factura {number} emitida ({count})", refused: "No se emitió: {reason}" } },
    })
    const issue = defineAction(orders, {
      id: "orders.issue",
      run: () => Promise.resolve({ number: "INV-7" }),
      success: (result) => msg("orders.issued", { number: result.number }),
      error: (error) => msg("orders.refused", { reason: error.message }),
    })
    expect(issue.in(worded).successWords({ number: "INV-7" }, { ...screen, count: 1 })).toBe(
      "Factura INV-7 emitida (1)",
    )
    expect(issue.successWords({ number: "INV-7" }, { ...screen, count: 1 })).toBe("orders.issued")
    const offline = defineErrors().classify(new ServiceFailure(serviceError(ServiceErrorKind.server, "sin conexión")))
    expect(issue.in(worded).errorWords(offline, screen)).toBe("No se emitió: sin conexión")
  })

  test("words a refusal's reason given as a message, for people and agents", () => {
    const paid = defineResource("orders", {
      one: "Order",
      other: "Orders",
      service: memoryService(z.object({ id: z.number(), paid: z.boolean() }), { rows: [] }),
      title: (record) => String(record.id),
      fields: {
        id: data(z.number()),
        paid: flagField(),
      },
      can: { update: unpaid },
    })
    const spanish = defineLocale("es", { base: locale, messages: { orders: { paid: "Ya está pagado." } } })
    const row = { id: 1, paid: true }
    expect(paid.in(spanish).check(ResourceAction.update, row)).toEqual(
      denied("Ya está pagado.", { rule: "orders:can" }),
    )
    expect(paid.check(ResourceAction.update, row)).toEqual(denied("orders.paid", { rule: "orders:can" }))
    const refund = defineAction(paid, {
      id: "orders.refund",
      can: ({ row: refunded }) => (refunded?.paid === true ? true : { allowed: false, reason: msg("orders.paid") }),
      run: () => Promise.resolve(),
    })
    expect(checkAction(refund.in(spanish), { kind: TargetKind.row, row: { id: 2, paid: false } })).toEqual(
      denied("Ya está pagado.", { rule: "orders.refund:can" }),
    )
  })

  test("labels a subdocument and its fields from one nested entry", () => {
    const address = z.object({ city: z.string() })
    const shipped = defineResource("shipments", {
      one: "Shipment",
      other: "Shipments",
      service: memoryService(z.object({ id: z.number(), shipping: address }), { rows: [] }),
      title: (record) => String(record.id),
      fields: {
        id: data(z.number()),
        shipping: groupField(
          {
            city: textField(),
          },
          { required: true, column: false },
        ),
      },
    })
    const spanish = defineLocale("es", {
      base: locale,
      messages: { resources: { shipments: { fields: { shipping: { label: "Envío", city: "Ciudad" } } } } },
    })
    const field = shipped
      .in(spanish)
      .formFields(FormStage.create)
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

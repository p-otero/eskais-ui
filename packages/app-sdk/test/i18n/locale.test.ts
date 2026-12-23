import { describe, expect, test } from "vitest"
import { z } from "zod"

import es from "../../locales/es.json"
import {
  choiceField,
  data,
  dataLabelsOf,
  defineValues,
  textField,
  defineLocale,
  memoryService,
  msg,
  resolveText,
} from "../../src/index.ts"
import { fromI18next, fromIntl, fromNextIntl, type I18nextLike, type NextIntlTranslator } from "../../src/entry/i18n.ts"
import { flattenCatalog } from "../../src/i18n/define-locale.ts"
import { defineResource } from "../../src/resource/define-resource.ts"
import { formatMessage } from "../../src/i18n/format.ts"

const base = defineLocale("es", { messages: es })

describe("defineLocale", () => {
  test("overrides a base key by key and keeps the rest", () => {
    const locale = defineLocale("es", { base: es, messages: { save: "Grabar", audit: { createdAt: "Creado" } } })
    expect(locale.t("save")).toBe("Grabar")
    expect(locale.t("cancel")).toBe("Cancelar")
    expect(locale.t("audit.createdAt")).toBe("Creado")
    expect(locale.t("audit.updatedAt")).toBe("Modificado")
    expect(locale.has("audit.updatedBy")).toBe(true)
    expect(locale.has("missing")).toBe(false)
    expect(locale.t("missing")).toBe("missing")
  })

  test("takes another locale as its base", () => {
    const locale = defineLocale("es-MX", { base, messages: { create: "Agregar {one}" } })
    expect(dataLabelsOf(locale).create("Pedido")).toBe("Agregar pedido")
    expect(locale.t("cancel")).toBe("Cancelar")
  })

  test("fails at once on a broken message", () => {
    expect(() => defineLocale("es", { messages: { save: "{n, plural, one {x}}" } })).toThrow(/other branch/)
  })

  test("strict requires every message and each resource's name, values and fields the shipped fields.* don't word", () => {
    const Status = { open: "open", done: "done" } as const
    const tasks = defineResource<{ id: number; summary: string; status: (typeof Status)[keyof typeof Status] }>()(
      "tasks",
      {
        one: "Task",
        other: "Tasks",
        service: memoryService(z.object({ id: z.number(), summary: z.string(), status: z.enum(Status) }), { rows: [] }),
        title: (row) => row.summary,
        fields: {
          id: data(z.number()),
          summary: textField(),
          status: choiceField(defineValues({ open: "Open", done: "Done" }), { required: true }),
        },
      },
    )
    const tasksMessages = {
      one: "Tarea",
      other: "Tareas",
      fields: { summary: "Resumen" },
      values: { status: { open: "Abierta", done: "Hecha" } },
    }
    const locale = defineLocale.strict("es", {
      resources: [tasks],
      messages: { ...es, resources: { tasks: tasksMessages } },
    })
    expect(tasks.in(locale).label(2)).toBe("Tareas")
    expect([tasks.in(locale).fieldLabel("summary"), tasks.in(locale).fieldLabel("status")]).toEqual([
      "Resumen",
      "Estado",
    ])
    defineLocale.strict("es", {
      resources: [tasks],
      // @ts-expect-error -- Spec: a strict catalog without a field's label doesn't compile.
      messages: { ...es, resources: { tasks: { ...tasksMessages, fields: { status: "Situación" } } } },
    })
    defineLocale.strict("es", {
      resources: [tasks],
      // @ts-expect-error -- Spec: nor one without a value of an enum.
      messages: { ...es, resources: { tasks: { ...tasksMessages, values: { status: { open: "Abierta" } } } } },
    })
    const { save: _save, ...withoutSave } = es
    defineLocale.strict("es", {
      resources: [tasks],
      // @ts-expect-error -- Spec: nor one without a generic message.
      messages: { ...withoutSave, resources: { tasks: tasksMessages } },
    })
  })
})

describe("Text", () => {
  test("is a string, a message by key or a function of t", () => {
    const locale = defineLocale("es", {
      base,
      messages: { orders: { late: "{count, plural, one {# tarde} other {# tarde}}" } },
    })
    expect(resolveText("Hola", locale)).toBe("Hola")
    expect(resolveText(msg("orders.late", { count: 2 }), locale)).toBe("2 tarde")
    expect(resolveText((t) => t("save"), locale)).toBe("Guardar")
    expect(resolveText(msg("orders.late"), undefined)).toBe("orders.late")
  })
})

describe("adapters", () => {
  const catalog = flattenCatalog(es)

  test("fromNextIntl reads next-intl's translator and falls back to a base", () => {
    const messages: Record<string, string> = { save: "Guardar ya" }
    const t: NextIntlTranslator = Object.assign(
      (key: string, values?: Record<string, unknown>) => formatMessage(messages[key] ?? key, values, "es"),
      { has: (key: string) => key in messages },
    )
    const locale = fromNextIntl(t, { locale: "es", base })
    expect(locale.code).toBe("es")
    expect(locale.t("save")).toBe("Guardar ya")
    expect(locale.t("cancel")).toBe("Cancelar")
  })

  test("fromI18next reads i18n.t under its namespace", () => {
    const asked: unknown[] = []
    const i18n: I18nextLike = {
      language: "es",
      t: (key, options) => {
        asked.push(options?.ns)
        return formatMessage(catalog[key] ?? key, options, "es")
      },
      exists: (key) => key in catalog,
    }
    const locale = fromI18next(i18n)
    expect(dataLabelsOf(locale).create("Pedido")).toBe("Nuevo pedido")
    expect(asked).toContain("eskais")
  })

  test("fromIntl reads FormatJS's flat, prefixed ids", () => {
    const messages = flattenCatalog(es, "eskais")
    const locale = fromIntl({
      locale: "es",
      messages,
      formatMessage: ({ id }, values) => formatMessage(messages[id] ?? id, values, "es"),
    })
    expect(locale.code).toBe("es")
    expect(dataLabelsOf(locale).empty("Pedidos")).toBe("No hay pedidos")
    expect(locale.has("eskais.save")).toBe(false)
    expect(locale.has("save")).toBe(true)
  })
})

import { z } from "zod"
import { describe, expect, test } from "vitest"

import { AppProblemCode, ProblemSeverity } from "../../src/app/check-app-problem.ts"
import { checkApp } from "../../src/app/check-app.ts"
import {
  data,
  defineAction,
  defineApp,
  defineLocale,
  defineResource,
  defineValues,
  Hidden,
  isShortcut,
  memoryService,
  msg,
  restService,
  std,
  textField,
  translate,
  type AppProblem,
  type Shortcut,
} from "../../src/index.ts"
import { defineTenant, TenantLocation, TenantTransport, type TenantRecord } from "../../src/entry/settings.ts"
import { isApp } from "../../src/app/define-app.ts"
import { assumeType } from "../../src/core/assume.ts"
import { app as broken, nav as brokenNav } from "../fixtures/apps/broken/app.ts"
import { app as clean, nav as cleanNav } from "../fixtures/apps/clean/app.ts"

const found = (problems: readonly AppProblem[]) =>
  problems.map((problem) => [
    problem.severity,
    problem.code,
    problem.resource ?? problem.action ?? problem.item ?? problem.key,
  ])

const shown = (problems: readonly AppProblem[]) => problems.map(({ code, message }) => [code, message])

const row = z.object({ id: z.number(), title: z.string() })
type Row = z.infer<typeof row>

const hides = (): Hidden => Hidden

const named = (key: string, words: { title: (row: Row) => string; description?: (row: Row) => string }) =>
  defineResource(key, {
    one: "One",
    other: "Many",
    service: memoryService(row, { rows: [] }),
    ...words,
    fields: { id: data(z.number()), title: textField({ label: "Title", can: hides }) },
  })

function minimal(options: { tenant?: boolean; transport?: boolean } = {}) {
  const tenant = defineTenant({
    location: { kind: TenantLocation.path },
    list: () => Promise.resolve<TenantRecord[]>([]),
    send: { transport: TenantTransport.query },
  })
  const notes = defineResource("notes", {
    one: "notes",
    other: "notes",
    service:
      options.transport === true
        ? restService<Row, number>("/api/notes", { tenant })
        : memoryService(row, { rows: [] }),
    title: (record) => record.title,
    fields: {
      id: data(z.number()),
      title: textField(),
    },
  })
  const tags = defineResource("tags", {
    one: "tags",
    other: "tags",
    service: memoryService(row, { rows: [] }),
    title: (record) => record.title,
    fields: {
      id: data(z.number()),
      title: textField(),
    },
  })
  return defineApp({
    resources: [notes, tags],
    ...(options.tenant === true ? { tenant, shared: [tags] } : {}),
    locales: [defineLocale("en", { messages: { fields: { title: "Title" } } })],
  })
}

describe("defineApp", () => {
  test("gathers the resources' actions once, with the app's own first", () => {
    expect(isApp(clean)).toBe(true)
    expect(isApp(cleanNav)).toBe(false)
    expect(clean.id).toBe("app")
    expect(clean.actions.map((action) => action.id)).toEqual(["orders.cancel"])
    expect(clean.resource("orders")?.key).toBe("orders")
    expect(clean.resource("nothing")).toBeUndefined()
  })

  test("serviceOf prefers the server's service by key; tenantScoped leaves shared resources out", () => {
    const app = minimal({ tenant: true })
    const [notes, tags] = app.resources
    const server = memoryService(row, { rows: [] })
    const withServer = defineApp({ ...app.options, services: { notes: server } })
    expect(withServer.serviceOf(notes!)).toBe(server)
    expect(withServer.serviceOf(tags!)).toBe(tags!.service)
    expect(app.tenantScoped(notes!)).toBe(true)
    expect(app.tenantScoped(tags!)).toBe(false)
    expect(minimal().tenantScoped(notes!)).toBe(false)
  })
})

describe("checkApp", () => {
  test("passes an app whose definitions are complete", () => {
    expect(checkApp(clean, { nav: cleanNav })).toEqual([])
  })

  test("reports what the definitions leave open, deterministically", () => {
    const problems = checkApp(broken, { nav: brokenNav })
    expect(found(problems)).toEqual([
      [ProblemSeverity.error, AppProblemCode.actionLabel, "orders.delete"],
      [ProblemSeverity.error, AppProblemCode.actionLabel, "export"],
      [ProblemSeverity.warning, AppProblemCode.untranslatedLabel, "orders.archive"],
      [ProblemSeverity.error, AppProblemCode.navMissingResource, "customers"],
      [ProblemSeverity.error, AppProblemCode.navMissingResource, "reports"],
      [ProblemSeverity.error, AppProblemCode.destructiveWithoutConfirm, "orders.delete"],
      [ProblemSeverity.error, AppProblemCode.fieldLabel, "orders"],
      [ProblemSeverity.error, AppProblemCode.tenantTransport, "orders"],
    ])
    expect(problems.find((problem) => problem.code === AppProblemCode.fieldLabel)).toMatchObject({
      key: "resources.orders.fields.total",
      locales: ["fr"],
    })
    expect(problems.find((problem) => problem.code === AppProblemCode.actionLabel)).toMatchObject({
      action: "orders.delete",
      key: "resources.orders.actions.delete",
      locales: ["fr"],
    })
    expect(checkApp(broken, { nav: brokenNav })).toEqual(problems)
  })

  test("a plain label is the first language's; the others need it in their catalog", () => {
    const notes = defineResource("notes", {
      one: "Note",
      other: "Notes",
      service: memoryService(row, { rows: [] }),
      title: (note) => note.title,
      fields: { id: data(z.number()), title: textField({ label: "Title" }) },
    })
    const archive = defineAction(notes, { id: "notes.archive", label: "Archive", run: async () => {} })
    const words = { resources: { notes: { fields: { title: "Titre" }, actions: { archive: "Archiver" } } } }
    const check = (others: Record<string, typeof words> = {}) =>
      checkApp(
        defineApp({
          resources: [notes],
          actions: [archive],
          locales: [
            defineLocale("en"),
            ...Object.entries(others).map(([code, messages]) => defineLocale(code, { messages })),
          ],
        }),
      )
    const none = assumeType<typeof words>({})

    expect(check()).toEqual([])
    expect(check({ fr: words })).toEqual([])
    expect(found(check({ fr: none }))).toEqual([
      [ProblemSeverity.warning, AppProblemCode.untranslatedLabel, "notes.archive"],
      [ProblemSeverity.warning, AppProblemCode.untranslatedLabel, "notes"],
    ])
    expect(check({ fr: words, de: none })).toMatchObject([
      {
        code: AppProblemCode.untranslatedLabel,
        action: "notes.archive",
        message: 'notes.archive shows "Archive" in de',
        suggestion: "translate its label to de",
      },
      {
        code: AppProblemCode.untranslatedLabel,
        resource: "notes",
        key: "title",
        message: 'notes.title shows "Title" in de',
      },
    ])
  })

  test("words a language loads with their screen are there: `translate` types them whole", () => {
    const notes = defineResource("notes", {
      one: "Note",
      other: "Notes",
      service: memoryService(row, { rows: [] }),
      title: (note) => note.title,
      fields: { id: data(z.number()), title: textField({ label: "Heading" }) },
    })
    const es = defineLocale("es", {
      messages: {},
      words: {
        notes: () =>
          Promise.resolve({
            default: [translate(notes, "es", { one: "Nota", other: "Notas", fields: { title: "Título" } })],
          }),
      },
    })
    expect(checkApp(defineApp({ resources: [notes], locales: [defineLocale("en"), es] }))).toEqual([])
  })

  describe("the languages of the words", () => {
    const priority = defineValues({ high: "High", low: "Low" })
    const spanish = [translate(priority, "es", { high: "Alta", low: "Baja" })]

    test("the definitions' own is the one nothing is translated to, though the app starts in another", () => {
      const app = defineApp({ resources: [], locales: [defineLocale("es"), defineLocale("en")] })
      expect(shown(checkApp(app, { modules: { "values.ts": { priority }, "es.ts": { default: spanish } } }))).toEqual([
        [AppProblemCode.untranslatedLabel, 'priority (values.ts) shows "High" in es'],
        [AppProblemCode.untranslatedLabel, 'priority (values.ts) shows "Low" in es'],
      ])
    })

    test("are the ones a module exports, alone, in a record or as the app's `locales`, when the app has none", () => {
      const app = defineApp({ resources: [] })
      const en = defineLocale("en")
      const fr = defineLocale("fr")
      const missing = [
        [AppProblemCode.untranslatedLabel, 'priority (values.ts) shows "High" in fr'],
        [AppProblemCode.untranslatedLabel, 'priority (values.ts) shows "Low" in fr'],
      ]
      const { locales } = defineApp({ resources: [], locales: [en, fr] })
      for (const languages of [{ en, fr }, { locales: { en, fr } }, { locales: [en, fr] }, { locales }])
        expect(shown(checkApp(app, { modules: { "values.ts": { priority }, "locales.ts": languages } }))).toEqual(
          missing,
        )
    })

    test("translations with no language to check them in are said, never passed over", () => {
      const modules = { "values.ts": { priority }, "es.ts": { default: spanish } }
      expect(shown(checkApp(defineApp({ resources: [] }), { modules }))).toEqual([
        [AppProblemCode.wordModules, "the app has translations to es and no language to check them in"],
      ])
    })

    test("a message is its catalogs' to word, and the package's own are there in English", () => {
      const close = defineAction({
        id: "close",
        label: msg(std.close),
        success: msg("closed"),
        run: () => Promise.resolve(),
      })
      const check = (code: string) =>
        shown(checkApp(defineApp({ resources: [], actions: [close], locales: [defineLocale(code)] })))
      expect(check("en")).toEqual([])
      expect(check("es")).toEqual([
        [AppProblemCode.actionLabel, "close's label close is in no catalog: it shows its id"],
      ])
    })
  })

  test("a service that sends the tenant passes; one that sends it without a tenant in the app is reported", () => {
    expect(found(checkApp(minimal({ tenant: true })))).toEqual([
      [ProblemSeverity.error, AppProblemCode.tenantTransport, "notes"],
    ])
    expect(checkApp(minimal({ tenant: true, transport: true }))).toEqual([])
    expect(found(checkApp(minimal({ transport: true })))).toEqual([
      [ProblemSeverity.warning, AppProblemCode.tenantUndeclared, "notes"],
    ])
  })

  test("an action's request needs a service that sends it and a value for each name in its path", () => {
    const base = minimal()
    const [notes] = base.resources
    const { request: _request, ...silent } = memoryService(row, { rows: [] })
    const drafts = defineResource("drafts", {
      one: "drafts",
      other: "drafts",
      service: silent,
      title: (record) => record.title,
      fields: {
        id: data(z.number()),
        title: textField(),
      },
    })
    const actions = [
      defineAction(notes!, { id: "notes.pin", request: { path: "{id}/pin/{title}" } }),
      defineAction(notes!, { id: "notes.share", request: { path: "{id}/share/{userId}" } }),
      defineAction(notes!, {
        id: "notes.assign",
        input: {
          userId: textField(),
        },
        request: { path: "{id}/assign/{userId}" },
      }),
      defineAction(drafts, { id: "drafts.send", request: { path: "{id}/send" } }),
    ]
    const problems = checkApp(defineApp({ ...base.options, actions })).filter(
      (problem) => problem.code === AppProblemCode.actionRequest,
    )
    expect(found(problems)).toEqual([
      [ProblemSeverity.error, AppProblemCode.actionRequest, "notes.share"],
      [ProblemSeverity.error, AppProblemCode.actionRequest, "drafts.send"],
    ])
    expect(problems[0]?.message).toContain("userId")
  })

  test("a title that reads a field with a `can` is a warning, however it names the record", () => {
    const resources = [
      named("arrow", { title: (record) => `#${String(record.id)} ${record.title}` }),
      named("taken-apart", { title: ({ id, title: name }) => `${String(id)} ${name}` }),
      named("described", { title: (record) => String(record.id), description: (record) => record.title }),
      named("open", { title: (record) => String(record.id) }),
    ]
    const app = defineApp({ resources, locales: [defineLocale("en", { messages: {} })] })
    const warned = checkApp(app).filter(({ code }) => code === AppProblemCode.protectedTitle)
    expect(found(warned)).toEqual(
      ["arrow", "taken-apart", "described"].map((key) => [ProblemSeverity.warning, AppProblemCode.protectedTitle, key]),
    )
    expect(warned[2]?.message).toContain("description reads title")
  })

  test("an undo stands for a confirmation, and confirm: false is a warning", () => {
    const base = minimal()
    const [notes] = base.resources
    const undone = defineAction(notes!, {
      id: "notes.remove",
      run: async () => {},
      undo: async () => {},
    })
    const unconfirmed = defineAction(notes!, { id: "notes.purge", confirm: false, run: async () => {} })
    const problems = checkApp(defineApp({ ...base.options, actions: [undone, unconfirmed] }))
    expect(problems.filter((problem) => problem.code === AppProblemCode.destructiveWithoutConfirm)).toEqual([
      expect.objectContaining({ severity: ProblemSeverity.warning, action: "notes.purge" }),
    ])
  })

  test("a shortcut the compiler didn't see is reported when it isn't keys a person can press", () => {
    const base = minimal()
    const [notes] = base.resources
    const typo: string = "mod+shfit+r"
    const actions = [
      defineAction(notes!, { id: "notes.pin", shortcut: "mod+shift+p", run: async () => {} }),
      defineAction(notes!, { id: "notes.share", shortcut: assumeType<Shortcut>(typo), run: async () => {} }),
    ]
    const problems = checkApp(defineApp({ ...base.options, actions })).filter(
      (problem) => problem.code === AppProblemCode.shortcut,
    )
    expect(found(problems)).toEqual([[ProblemSeverity.error, AppProblemCode.shortcut, "notes.share"]])
    expect(problems[0]?.message).toContain('"mod+shfit+r"')
  })

  test("isShortcut takes up to three modifiers and a key, or two keys", () => {
    // @ts-expect-error a misspelt modifier fails to compile
    const misspelt: Shortcut = "mod+shfit+r"
    expect(isShortcut(misspelt)).toBe(false)
    expect(["mod+k", "shift+mod+r", "g o", "?", "shift+?", "mod+alt+shift+f12"].every(isShortcut)).toBe(true)
    expect(["mod+shfit+r", "mod+ctrl+alt+shift+k", "mod+mod+k", "G", "g o p", "mod+g o", ""].some(isShortcut)).toBe(
      false,
    )
  })
})

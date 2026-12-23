import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import en from "../../locales/en.json"
import es from "../../locales/es.json"
import { appLocale } from "../../src/i18n/app-locale.ts"
import { defineAssignee, defineWorkflow } from "../../src/entry/features.ts"
import {
  choiceField,
  data,
  defineAction,
  defineErrors,
  defineLocale,
  defineResource,
  defineValues,
  memoryService,
  msg,
  numberField,
  readOnlyService,
  resolveText,
  ResourceAction,
  serviceError,
  ServiceErrorKind,
  textField,
  translate,
} from "../../src/index.ts"
import { defineImport, FileFormat } from "../../src/entry/files.ts"
import { defineJob } from "../../src/entry/live.ts"
import { defineLocales } from "../../src/i18n/define-locales.ts"
import { allowed, denied } from "../decisions.ts"
import { englishCatalog } from "./english-catalog.ts"

const english = defineLocale("en", {
  base: en,
  messages: { resources: { tasks: { one: "Task", other: "Tasks", create: "New task" } } },
})
const taskStatus = defineValues({ open: "Open", done: "Done" })

const spanishWords = defineLocale("es", {
  base: es,
  messages: {
    resources: {
      tasks: {
        one: "Tarea",
        other: "Tareas",
        create: "Nueva tarea",
        actions: { archive: "Archivar" },
        values: { status: { open: "Abierta", done: "Hecha" } },
      },
    },
  },
  words: {
    tasks: () => Promise.resolve({ default: [translate(taskStatus, "es", { open: "Abierta", done: "Hecha" })] }),
  },
})

await spanishWords.scopes!.load()
const spanish = spanishWords.scopes!.latest()

const task = z.object({ id: z.number(), title: z.string(), status: z.enum(["open", "done"]), ownerId: z.number() })
type Task = z.infer<typeof task>

function setup() {
  const tasks = defineResource("tasks", {
    one: "Task",
    other: "Tasks",
    service: memoryService<Task, number>(task, { rows: [] }),
    title: (row) => row.title,
    fields: {
      id: data(z.number()),
      title: textField(),
      status: choiceField(taskStatus, { required: true }),
      ownerId: numberField({ required: true }),
    },
  })
  const archive = defineAction(tasks, { id: "tasks.archive", run: () => Promise.resolve() })
  const workflow = defineWorkflow({ resource: tasks, field: "status", states: taskStatus })
  return { tasks, archive, status: taskStatus, workflow }
}

const offline = serviceError(ServiceErrorKind.network, "fetch failed")

let stop: (() => void) | undefined
afterEach(() => {
  stop?.()
  stop = undefined
  document.cookie = "lang=; Max-Age=0; Path=/"
})

describe("the app's language", () => {
  test("is the package's English until the app defines one", () => {
    const errors = defineErrors()
    expect(errors.text(errors.classify(offline))).toBe(en.errors.network)
    expect(resolveText(msg("save"))).toBe("Save")
    expect(
      defineJob({ id: "report", start: () => Promise.resolve("r"), status: () => Promise.reject(new Error()) }).label(),
    ).toBe("report")
  })

  test("defineLocales: every definition and method speaks the current language and follows a switch", () => {
    const changed = vi.fn()
    const locales = defineLocales({ locales: [english, spanish], default: "es", detect: false, onChange: changed })
    const { tasks, archive, status, workflow } = setup()
    const errors = defineErrors()
    const owner = defineAssignee<Task>()({ resource: () => tasks, key: "ownerId" })

    expect(locales.current()).toBe(spanish)
    expect(archive.label).toBe("Archivar")
    expect(tasks.createLabel).toBe("Nueva tarea")
    expect(tasks.label(2)).toBe("Tareas")
    expect(status.label("open")).toBe("Abierta")
    expect(workflow.move.label).toBe(es.workflow.change)
    expect(errors.text(errors.classify(offline))).toBe(es.errors.network)
    expect(owner.text(null)).toBe(es.assignee.unassigned)

    const listener = vi.fn()
    const unsubscribe = locales.subscribe(listener)
    expect(locales.set("en")).toEqual(allowed)
    unsubscribe()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(changed).toHaveBeenCalledWith(english)
    expect(document.documentElement.lang).toBe("en")
    expect(appLocale.get()).toBe(english)
    expect(archive.label).toBe("tasks.archive")
    expect(tasks.createLabel).toBe("New task")
    expect(status.label("open")).toBe("Open")
    expect(errors.text(errors.classify(offline))).toBe(en.errors.network)
    expect(owner.text(null)).toBe(en.assignee.unassigned)
    expect(archive.in(spanish).label).toBe("Archivar")
  })

  test("set names an end state, and refuses a language the app doesn't ship, with why", () => {
    const locales = defineLocales({ locales: [english, spanish], default: "en", detect: false })
    expect(locales.set("en")).toEqual(allowed)
    expect(locales.set("fr")).toEqual(denied("This app has no fr translation."))
    expect(locales.current()).toBe(english)
  })

  test("a cookie keeps the choice, and the browser starts from it", () => {
    const first = defineLocales({ locales: [english, spanish], default: "en", persist: { cookie: "lang" } })
    expect(first.set("es")).toEqual(allowed)
    expect(document.cookie).toContain("lang=es")
    const reloaded = defineLocales({ locales: [english, spanish], default: "en", persist: { cookie: "lang" } })
    expect(reloaded.current()).toBe(spanish)
  })

  test("a code alone is worded by the package's English and formats in its own language", () => {
    const locales = defineLocales({ locales: ["en", "fr"], default: "fr", detect: false })
    expect(locales.current().code).toBe("fr")
    expect(resolveText(msg("save"))).toBe("Save")
  })

  test("fromRequest: the profile, then the cookie, then Accept-Language, then the default", () => {
    const locales = defineLocales({ locales: [english, spanish], default: "en", persist: { cookie: "lang" } })
    const headers = new Headers({ "accept-language": "es-MX,es;q=0.9" })
    expect(locales.fromRequest(headers)).toBe(spanish)
    expect(locales.fromRequest(new Request("https://app.test/", { headers }))).toBe(spanish)
    const cookies = new Map([["lang", { value: "en" }]])
    expect(locales.fromRequest({ headers, cookies })).toBe(english)
    expect(locales.fromRequest({ headers, cookies, profile: "es" })).toBe(spanish)
    expect(locales.fromRequest(new Headers({ "accept-language": "de" }))).toBe(english)
    expect(locales.fromRequest(new Headers({ cookie: "theme=dark; lang=es" }))).toBe(spanish)
    const quiet = defineLocales({ locales: [english, spanish], default: "en", detect: false })
    expect(quiet.fromRequest(headers)).toBe(english)
  })

  test("a resolver (a server's request) wins while it answers", () => {
    defineLocales({ locales: [english, spanish], default: "en", detect: false })
    let request: typeof spanish | undefined = spanish
    stop = appLocale.resolveWith(() => request)
    expect(resolveText(msg("save"))).toBe(es.save)
    request = undefined
    expect(resolveText(msg("save"))).toBe(en.save)
  })

  test("a resource's and an import's refusals speak the request's language", () => {
    const note = z.object({ id: z.number(), text: z.string() })
    const notes = defineResource("localeNotes", {
      one: "Note",
      other: "Notes",
      service: readOnlyService(memoryService(note, { rows: [] })),
      title: (row) => row.text,
      fields: {
        id: data(z.number()),
        text: textField(),
      },
    })
    const csvOnly = defineImport(notes, { formats: [FileFormat.csv] })
    expect(notes.check(ResourceAction.create)).toEqual(denied("this resource is read-only"))
    stop = appLocale.resolveWith(() => spanish)
    expect(notes.check(ResourceAction.create)).toEqual(denied("este recurso es de solo lectura"))
    expect(notes.check(ResourceAction.restore)).toEqual(denied("este recurso es de solo lectura"))
    expect(notes.check(ResourceAction.history)).toEqual(denied("este recurso no guarda historial"))
    expect(csvOnly.checkFormat(FileFormat.xlsx)).toEqual(denied("esta importación admite archivos csv"))
    expect(
      defineJob({
        id: "localeJob",
        start: () => Promise.resolve("r"),
        status: () => Promise.reject(new Error()),
      }).checkCancel("missing"),
    ).toEqual(denied(es.work.cantCancel))
  })

  test("the package's English catalog is locales/en.json", () => {
    expect(englishCatalog).toEqual(en)
  })
})

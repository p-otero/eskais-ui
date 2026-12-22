import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  createSession,
  data,
  defineLocale,
  defineNav,
  defineResource,
  defineView,
  memoryService,
  navItem,
  numberField,
  restService,
  ScreenKind,
  ServiceErrorKind,
  TargetKind,
  textField,
  type ResourceCan,
} from "../../src/index.ts"
import { parentFilter } from "../../src/entry/blocks.ts"
import { scopedUnder } from "../../src/resource/scope.ts"
import { navScreen } from "../../src/next/index.ts"
import { resourceTableQuery } from "../../src/react/keys.ts"
import { isRecord, isString } from "../../src/core/guards.ts"
import { failure, signal } from "../fixtures.ts"
import { allowed, denied } from "../decisions.ts"

type Project = { id: number; name: string }
type Task = { id: number; projectId: number; title: string }

type Call = { url: URL; method: string; body: unknown }

function fakeFetch(answer: (call: Call) => unknown = () => ({ items: [], total: 0 })) {
  const calls: Call[] = []
  const send: typeof fetch = (input, init) => {
    const url = new URL(isString(input) ? input : input instanceof URL ? input.href : input.url, "http://x")
    const raw = init?.body
    const body: unknown = isString(raw) ? JSON.parse(raw) : undefined
    const call = { url, method: init?.method ?? "GET", body }
    calls.push(call)
    return Promise.resolve(new Response(JSON.stringify(answer(call)), { status: 200 }))
  }
  return { send, calls }
}

const context = () => ({ signal: signal() })
const page = { sort: [], size: 20, position: { page: 1 } }

function workspace(can?: ResourceCan<Task>) {
  const projectSchema = z.object({ id: z.number(), name: z.string() })
  const taskSchema = z.object({ id: z.number(), projectId: z.number(), title: z.string() })
  const projects = defineResource("projects", {
    one: "Project",
    other: "Projects",
    service: memoryService<Project, number>(projectSchema, { rows: [{ id: 7, name: "Launch" }] }),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField(),
    },
  })
  const tasks = defineResource<Task>()("tasks", {
    one: "Task",
    other: "Tasks",
    schema: taskSchema,
    service: memoryService<Task, number>(taskSchema, {
      rows: [
        { id: 1, projectId: 7, title: "Copy" },
        { id: 2, projectId: 8, title: "Logo" },
      ],
    }),
    title: (row) => row.title,
    fields: {
      id: data(z.number()),
      projectId: numberField({ required: true }),
      title: textField(),
    },
    scope: { parent: () => projects, key: "projectId" },
    ...(can === undefined ? {} : { can }),
  })
  return { projects, tasks }
}

describe("restService path templates", () => {
  test("a {name} in the base is filled from the filter and leaves the query", async () => {
    const { send, calls } = fakeFetch()
    const service = restService<Task, number, { projectId?: number; status?: string }>(
      "/api/projects/{projectId}/tasks",
      { fetch: send, paths: { get: "/api/tasks", update: "/api/tasks", remove: "/api/tasks" } },
    )
    await service.list({ filter: { projectId: 7, status: "todo" }, ...page }, context())
    expect(calls[0]!.url.pathname).toBe("/api/projects/7/tasks")
    expect(calls[0]!.url.searchParams.get("status")).toBe("todo")
    expect(calls[0]!.url.searchParams.has("projectId")).toBe(false)
    await service.get(12, context())
    expect(calls[1]!.url.pathname).toBe("/api/tasks/12")
  })

  test("a create fills the path from its body, which no longer carries the value", async () => {
    const { send, calls } = fakeFetch((call) => ({ id: 3, ...(isRecord(call.body) ? call.body : {}), projectId: 7 }))
    const service = restService<Task, number, Record<string, unknown>, { projectId: number; title: string }>(
      "/api/tasks",
      { fetch: send, paths: { list: "/api/projects/{projectId}/tasks", create: "/api/projects/{projectId}/tasks" } },
    )
    const row = await service.create({ projectId: 7, title: "Copy" }, context())
    expect(calls[0]).toMatchObject({ method: "POST", body: { title: "Copy" } })
    expect(calls[0]!.url.pathname).toBe("/api/projects/7/tasks")
    expect(row.projectId).toBe(7)
  })

  test("paths may be functions of the filter or the body, and {id} places the id", async () => {
    const { send, calls } = fakeFetch(() => ({ count: 4 }))
    const service = restService<Task, number, { projectId?: number }>("/api/tasks", {
      fetch: send,
      paths: {
        list: (filter) => `/api/projects/${String(filter.projectId)}/tasks`,
        count: "/api/projects/{projectId}/tasks/count",
        get: "/api/v2/tasks/{id}/view",
      },
    })
    await service.list({ filter: { projectId: 9 }, ...page }, context())
    expect(calls[0]!.url.pathname).toBe("/api/projects/9/tasks")
    expect(calls[0]!.url.searchParams.get("projectId")).toBe("9")
    expect(await service.count!({ projectId: 9 }, context())).toBe(4)
    expect(calls[1]!.url.pathname).toBe("/api/projects/9/tasks/count")
    await service.get(5, context())
    expect(calls[2]!.url.pathname).toBe("/api/v2/tasks/5/view")
  })

  test("a path missing its value fails as a validation error that names it, without a request", async () => {
    const { send, calls } = fakeFetch()
    const service = restService<Task, number>("/api/projects/{projectId}/tasks", { fetch: send })
    const error = await failure(service.list({ filter: {}, ...page }, context()))
    expect(error.kind).toBe(ServiceErrorKind.validation)
    expect(error.message).toContain("projectId")
    await expect(service.get(1, context())).rejects.toThrow(/projectId/u)
    expect(calls).toHaveLength(0)
  })

  test("a delete by query fills the path from its filter", async () => {
    const { send, calls } = fakeFetch(() => ({}))
    const service = restService<Task, number, { projectId?: number; status?: string }>(
      "/api/projects/{projectId}/tasks",
      { fetch: send, bulkByQuery: true },
    )
    await service.remove({ kind: TargetKind.query, filter: { projectId: 7, status: "done" }, except: [] }, context())
    expect(calls[0]!.url.pathname).toBe("/api/projects/7/tasks")
    expect(calls[0]!.url.searchParams.get("status")).toBe("done")
  })

  test("batch reads and restores by ids go to their own paths when the base has a {name}", async () => {
    const { send, calls } = fakeFetch(() => [])
    const service = restService<Task, number>("/api/projects/{projectId}/tasks", {
      fetch: send,
      batch: true,
      restore: true,
      paths: { get: "/api/tasks", getMany: "/api/tasks", restore: "/api/tasks/restore" },
    })
    await service.getMany!([1, 2], context())
    expect(calls[0]!.url.pathname).toBe("/api/tasks")
    expect(calls[0]!.url.searchParams.getAll("ids")).toEqual(["1", "2"])
    await service.restore!({ kind: TargetKind.ids, ids: [1] }, context())
    expect(calls[1]).toMatchObject({ method: "POST", body: { ids: [1] } })
    expect(calls[1]!.url.pathname).toBe("/api/tasks/restore")
    const plain = restService<Task, number>("/api/tasks", { fetch: send, restore: true })
    await plain.restore!({ kind: TargetKind.ids, ids: [1] }, context())
    expect(calls[2]!.url.pathname).toBe("/api/tasks/restore")
  })

  test("a dot segment as an id or a path value fails as a validation error, without a request", async () => {
    const { send, calls } = fakeFetch()
    const service = restService<Task, string>("/api/projects/{projectId}/tasks", {
      fetch: send,
      paths: { get: "/api/tasks", update: "/api/tasks/{id}" },
    })
    expect((await failure(service.get("..", context()))).kind).toBe(ServiceErrorKind.validation)
    expect((await failure(service.update(".", {}, context()))).kind).toBe(ServiceErrorKind.validation)
    const listed = await failure(service.list({ filter: { projectId: ".." }, ...page }, context()))
    expect(listed.kind).toBe(ServiceErrorKind.validation)
    expect(listed.message).toContain("projectId")
    expect(calls).toHaveLength(0)
    await service.get("...", context())
    expect(calls[0]!.url.pathname).toBe("/api/tasks/...")
  })
})

describe("a resource with a scope", () => {
  test("matches only under its parent's record, with the parent's id", () => {
    const { tasks } = workspace()
    expect(tasks.match("/projects/7/tasks")).toEqual({ screen: ScreenKind.list, parent: "7" })
    expect(tasks.match("/projects/7/tasks/new")).toEqual({ screen: ScreenKind.create, parent: "7" })
    expect(tasks.match("/projects/7/tasks/1/edit")).toEqual({ screen: ScreenKind.edit, id: "1", parent: "7" })
    expect(tasks.match("/tasks")).toBeUndefined()
    expect(tasks.match("/projects/7")).toBeUndefined()
  })

  test("at(id) lists, creates and links under the parent, without the parent's column or field", async () => {
    const { tasks } = workspace()
    const launch = tasks.at(7)
    expect(launch.parent).toMatchObject({ key: "projectId", id: 7 })
    expect(tasks.at(7)).toBe(launch)
    expect(launch.paths.list()).toBe("/projects/7/tasks")
    expect(launch.paths.create()).toBe("/projects/7/tasks/new")
    expect(launch.paths.detail(1)).toBe("/projects/7/tasks/1")
    expect(launch.paths.edit(1)).toBe("/projects/7/tasks/1/edit")
    expect(launch.match("/projects/7/tasks/1")).toMatchObject({ id: "1" })
    expect(launch.match("/projects/8/tasks/1")).toBeUndefined()
    expect(launch.filterOf({ title: "C", projectId: 8 })).toEqual({ title: "C", projectId: 7 })
    expect(parentFilter(launch)).toEqual({ projectId: 7 })
    expect(parentFilter(tasks)).toEqual({})
    expect(launch.columns().map((column) => column.key)).not.toContain("projectId")
    expect(launch.formFields("create").map((field) => field.key)).toEqual(["title"])
    const listed = await launch.service.list({ filter: launch.filterOf({}), ...page }, context())
    expect(listed.items.map((task) => task.title)).toEqual(["Copy"])
  })

  test("a row's own page is under its parent, bound or not, and the binding outlives a locale", () => {
    const { tasks } = workspace()
    expect(tasks.paths.record({ id: 2, projectId: 8, title: "Logo" })).toBe("/projects/8/tasks/2")
    expect(tasks.at(7).paths.record({ id: 1, projectId: 7, title: "Copy" })).toBe("/projects/7/tasks/1")
    const spanish = tasks.at(7).in(defineLocale("es"))
    expect(spanish.parent?.id).toBe(7)
    expect(spanish.locale?.code).toBe("es")
    expect(spanish.paths.list()).toBe("/projects/7/tasks")
  })

  test("a resource without a scope can't be bound", () => {
    const { projects } = workspace()
    expect(() => projects.at(1)).toThrow(/has no scope/u)
    expect(projects.parent).toBeUndefined()
  })

  test("the manifest serves its nested paths and guards them with its own permissions", () => {
    const { projects, tasks } = workspace({
      create: ({ has }) => has("tasks.create") || { allowed: false, reason: "Viewers can't add tasks." },
    })
    const session = createSession({ user: { name: "Ana" } })
    const nav = defineNav({ items: [navItem(projects)] })
    nav.attach({ session })
    expect(scopedUnder(projects)).toContain(tasks)
    expect(nav.resources().map((resource) => resource.key)).toEqual(["tasks", "projects"])
    expect(nav.checkPath("/projects/7/tasks")).toEqual(allowed)
    expect(nav.checkPath("/projects/7/tasks/new")).toEqual(denied("Viewers can't add tasks."))
    const screen = navScreen(nav, "/projects/7/tasks/1")
    expect(screen).toMatchObject({ screen: ScreenKind.detail, id: 1 })
    expect(screen?.resource.parent?.id).toBe(7)
    expect(navScreen(nav, "/projects/7")).toMatchObject({ resource: projects, id: 7 })
  })

  test("a bound table's cache key holds its parent, so two projects never share a page", () => {
    const { tasks } = workspace()
    const one = resourceTableQuery(tasks.at(7), defineView(tasks.at(7)))
    const other = resourceTableQuery(tasks.at(8), defineView(tasks.at(8)))
    expect(one.page).not.toEqual(other.page)
    expect(one.query.filter).toMatchObject({ projectId: 7 })
  })
})

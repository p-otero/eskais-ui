import {
  ActionScope,
  dataLabelsEn,
  defineAction,
  defineNav,
  defineResource,
  FilterKind,
  memoryRouter,
  memoryService,
  navItem,
  type RouterAdapter,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { DataTable, type DataTableColumn } from "@/components/ui/data-table"
import { FilterField } from "@/components/ui/filter-field"
import { NavScreen } from "@/components/ui/nav-screen"
import { Pagination } from "@/components/ui/pagination"
import { ResourceTable } from "@/components/ui/resource-table"
import { filterSchemaOf } from "@/components/ui/resource-filter-schema"

afterEach(cleanup)

function Layer({ children, router }: { children: ReactNode; router: RouterAdapter }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} labels={dataLabelsEn} locale="en">
      {children}
    </DataLayer>
  )
}

type Project = { id: number; name: string }
type Task = { id: number; projectId: number; title: string; assigneeId: string; lowStock: boolean }
type Member = { id: number; name: string; role: string }

const projectSchema = z.object({ id: z.number(), name: z.string() })
const taskSchema = z.object({
  id: z.number(),
  projectId: z.number(),
  title: z.string(),
  assigneeId: z.string(),
  lowStock: z.boolean(),
})
const memberSchema = z.object({ id: z.number(), name: z.string(), role: z.string() })

function workspace() {
  const members = defineResource<Member>()({
    key: "members",
    label: { one: "Member", other: "Members" },
    schema: memberSchema,
    service: memoryService<Member, number>(memberSchema, {
      rows: [
        { id: 1, name: "Ana", role: "admin" },
        { id: 2, name: "Bruno", role: "member" },
      ],
    }),
    title: (row) => row.name,
  })
  const projects = defineResource<Project>()({
    key: "projects",
    label: { one: "Project", other: "Projects" },
    schema: projectSchema,
    service: memoryService<Project, number>(projectSchema, {
      rows: [
        { id: 7, name: "Launch" },
        { id: 8, name: "Rebrand" },
      ],
    }),
    title: (row) => row.name,
    columns: [{ key: "name", link: true }],
  })
  const tasks = defineResource<Task>()({
    key: "tasks",
    label: { one: "Task", other: "Tasks" },
    schema: taskSchema,
    service: memoryService<Task, number>(taskSchema, {
      rows: [
        { id: 1, projectId: 7, title: "Copy", assigneeId: "1", lowStock: true },
        { id: 2, projectId: 7, title: "Hero image", assigneeId: "2", lowStock: false },
        { id: 3, projectId: 8, title: "Logo", assigneeId: "2", lowStock: false },
      ],
    }),
    title: (row) => row.title,
    columns: [{ key: "title", link: true }, { key: "projectId" }],
    filters: [
      { key: "lowStock", as: FilterKind.checkbox, label: "Low stock" },
      {
        key: "assigneeId",
        label: "Assignee",
        resource: () => members,
        tokens: [
          { value: "me", label: "Me" },
          { value: "none", label: "Unassigned" },
        ],
        allLabel: "Anyone",
      },
    ],
    scope: { parent: () => projects, key: "projectId" },
  })
  return { members, projects, tasks }
}

describe("a resource with a scope under NavScreen", () => {
  test("lists only the parent's rows, links each to its nested page, and opens it", async () => {
    const { projects } = workspace()
    const router = memoryRouter("/projects/7/tasks")
    const nav = defineNav({ items: [navItem(projects)] })
    render(
      <Layer router={router}>
        <NavScreen nav={nav} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Tasks" })
    await within(table).findByText("Copy")
    expect(within(table).queryByText("Logo")).toBeNull()
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((header) => header.textContent)
    expect(headers.some((header) => header?.includes("projectId") === true)).toBe(false)
    expect(headers.some((header) => header?.includes("title") === true)).toBe(true)
    const link = within(table).getByRole("link", { name: "Copy" })
    expect(link.getAttribute("href")).toBe("/projects/7/tasks/1")
    act(() => {
      fireEvent.click(link)
    })
    expect(router.location().pathname).toBe("/projects/7/tasks/1")
    await screen.findByRole("heading", { name: "Copy" })
  })

  test("a path no resource has shows the not-found page", async () => {
    const { projects } = workspace()
    const nav = defineNav({ items: [navItem(projects)] })
    render(
      <Layer router={memoryRouter("/projects/7/nothing")}>
        <NavScreen nav={nav} />
      </Layer>,
    )
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Page not found")
  })
})

describe("ResourceTable for a resource with no page per record", () => {
  test("rows don't open, and each row's actions are named buttons in the row", async () => {
    const { members } = workspace()
    const promote = defineAction<Member>({
      id: "members.promote",
      label: "Make admin",
      resource: members,
      scope: [ActionScope.row],
      run: () => Promise.resolve(),
    })
    const router = memoryRouter("/members")
    render(
      <Layer router={router}>
        <ResourceTable resource={members} actions={[promote]} onRowOpen={false} inlineActions toolbar={false} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Members" })
    const actions = await within(table).findByRole("group", { name: "Actions for Bruno" })
    expect(within(actions).getByRole("button", { name: "Make admin" })).toBeTruthy()
    expect(within(actions).getByRole("button", { name: "Delete" })).toBeTruthy()
    expect(within(table).queryByRole("link")).toBeNull()
    fireEvent.doubleClick(within(table).getByText("Bruno"))
    expect(router.location().pathname).toBe("/members")
  })
})

describe("filters the block draws", () => {
  test("a checkbox filter, and a resource filter with tokens and its own All label", async () => {
    const { tasks } = workspace()
    const router = memoryRouter("/tasks")
    let schema: ReturnType<typeof filterSchemaOf> = {}
    function Read() {
      schema = filterSchemaOf(tasks, dataLabelsEn, undefined, { assigneeId: [{ value: "2", label: "Bruno" }] })
      return null
    }
    render(
      <Layer router={router}>
        <Read />
      </Layer>,
    )
    expect(schema.lowStock).toMatchObject({ kind: "boolean", checkbox: true, label: "Low stock" })
    expect(schema.assigneeId).toMatchObject({
      kind: "options",
      allLabel: "Anyone",
      options: [
        { value: "me", label: "Me" },
        { value: "none", label: "Unassigned" },
        { value: "2", label: "Bruno" },
      ],
    })
    const changes: unknown[] = []
    render(<FilterField field={schema.lowStock!} value={undefined} onValueChange={(value) => changes.push(value)} />)
    fireEvent.click(screen.getByRole("checkbox", { name: "Low stock" }))
    expect(changes).toEqual([true])
    render(<FilterField field={schema.assigneeId!} value={undefined} onValueChange={() => undefined} />)
    expect(screen.getByRole("combobox", { name: "Assignee" }).textContent).toContain("Anyone")
  })

  test("a table loads a token filter's rows from the resource", async () => {
    const { tasks } = workspace()
    render(
      <Layer router={memoryRouter("/tasks")}>
        <ResourceTable resource={tasks.at(7)} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Tasks" })
    await waitFor(() => expect(screen.getAllByText("Copy").length).toBeGreaterThan(0))
  })
})

describe("table parts", () => {
  test("a sortable column header is named by its text, and its button says it sorts", () => {
    const columns: DataTableColumn<{ id: string; name: string }>[] = [
      { id: "name", header: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
    ]
    render(<DataTable label="People" rows={[{ id: "1", name: "Ana" }]} columns={columns} getRowId={(row) => row.id} />)
    expect(screen.getByRole("columnheader", { name: "Name" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Sort by Name" })).toBeTruthy()
  })

  test("a page link's label gets the page count", () => {
    render(
      <Pagination
        page={2}
        pageCount={3}
        onPageChange={() => undefined}
        labels={{ page: (page, pageCount) => `Page ${String(page)} of ${String(pageCount)}` }}
      />,
    )
    expect(screen.getByLabelText("Page 3 of 3")).toBeTruthy()
  })
})

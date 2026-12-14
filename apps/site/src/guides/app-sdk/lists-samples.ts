export const resourceOptionsCode = `import { useResourceOptions } from "@eskais/app-sdk/react"

function SupplierSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  // every page of /api/suppliers?active=true, read once and cached per session
  const { options, truncated } = useResourceOptions(suppliers, { filter: { active: true }, label: (row) => row.name })
  return <NativeSelect options={options} value={value} onValueChange={(next) => onChange(next ?? "")} />
}

<ResourceCombobox resource={suppliers} all value={supplierId} onValueChange={setSupplierId} />`

export const scopedResourceCode = `export const tasks = defineResource<Task>()({
  key: "tasks",
  schema: task,
  // GET and POST /api/projects/7/tasks, GET, PATCH and DELETE /api/tasks/12
  service: restService<Task, number, TaskFilter, TaskInput>("/api/projects/{projectId}/tasks", {
    paths: { get: "/api/tasks", update: "/api/tasks", remove: "/api/tasks" },
  }),
  scope: { parent: () => projects, key: "projectId" },
  columns: [{ key: "title", link: true }, { key: "status", as: ColumnKind.status }],
})

tasks.at(7).paths.list() // "/projects/7/tasks", served by NavScreen and navPage
tasks.paths.record(task) // "/projects/7/tasks/12", under the task's own project`

export const listFiltersCode = `filters: [
  { key: "status", allLabel: msg("tasks.allStatuses") },
  {
    key: "assigneeId",
    resource: () => members,
    tokens: [
      { value: "me", label: msg("tasks.me") },
      { value: "none", label: msg("tasks.unassigned") },
    ],
    allLabel: msg("tasks.anyone"),
  },
  { key: "lowStock", as: FilterKind.checkbox },
]`

export const listSummaryCode = `export const orders = defineResource<Order>()({
  key: "orders",
  schema: order,
  service: restService<Order, string>("/api/orders"), // { items, total, summary: { count, held, amount } }
  columns: [{ key: "number" }, { key: "total", as: ColumnKind.currency }],
  summary: {
    schema: z.object({ count: z.number(), held: z.number(), amount: z.number() }),
    line: msg("orders.summary"), // "{held} of {count} orders on hold"
    totals: { total: "amount" }, // the last row of the table
  },
})

useResourceList(orders).summary?.held // number | undefined`

export const noPageTableCode = `<ResourceTable resource={members} actions={[changeRole]} onRowOpen={false} inlineActions />

// a "new since" count that isn't the table's total
const fresh = useResourceCount(tickets, {}, {
  refresh: { interval: 5_000 },
  read: { key: "new", count: (_filter, context) => api.get("/api/tickets/new-count", { since }, context) },
})`

export const plainDateCode = `import { plainDate } from "@eskais/app-sdk"

fmt.date("2026-12-06") // "Dec 6, 2026" in Los Angeles and in Auckland
const today = plainDate.today(fmt.timeZone)
const overdue = task.dueDate !== null && plainDate.compare(task.dueDate, today) < 0
const reminder = plainDate.add(task.dueDate, -1)`

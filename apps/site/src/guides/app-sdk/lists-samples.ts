export const resourceOptionsCode = `import { useResourceOptions } from "@eskais/app-sdk/react"

function SupplierSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  // every page of /api/suppliers?active=true, read once and cached per session
  const { options, truncated } = useResourceOptions(suppliers, { filter: { active: true }, label: (row) => row.name })
  return <NativeSelect options={options} value={value} onValueChange={(next) => onChange(next ?? "")} />
}

<ResourceCombobox resource={suppliers} all name="supplierId" defaultValue={null} />`

export const scopedResourceCode = `export const tasks = defineResource("tasks", {
  one: "Task",
  other: "Tasks",
  title: (row) => row.title,
  // GET and POST /api/projects/7/tasks, GET, PATCH and DELETE /api/tasks/12
  service: restService("/api/projects/{projectId}/tasks", {
    paths: { get: "/api/tasks", update: "/api/tasks", remove: "/api/tasks" },
  }),
  scope: { parent: () => projects, key: "projectId" },
  fields: {
    id: number(),
    projectId: data<number>(),
    title: text({ label: "Title", required: true }),
    status: choice(taskStatus, { label: "Status" }),
  },
})

tasks.at(7).paths.list() // "/projects/7/tasks", served by NavScreen and navPage
tasks.paths.record(task) // "/projects/7/tasks/12", under the task's own project`

export const listFiltersCode = `fields: {
  status: choice(taskStatus, { label: "Status", filter: { allLabel: "Any status" } }),
  dueOn: date({ label: "Due", filter: true }), // from one day to another
  priority: choice(priorities, { label: "Priority", filter: Filter.multiple }), // several at once
  assignee: relation(() => members, {
    label: "Assignee",
    show: "name",
    input: "assigneeId",
    nullable: true,
    column: { empty: unassigned },
    filter: { tokens: assigneeTokens }, // Me and Unassigned, before the members
  }),
},
filters: { overdue: flag({ label: "Overdue only" }) }, // a checkbox with no column`

export const listSummaryCode = `export const orders = defineResource("orders", {
  service: restService("/api/orders"), // { items, total, summary: { count, held, amount } }
  fields: { id: text(), number: text({ label: "Number" }), total: money({ label: "Total" }) },
  summary: {
    schema: z.object({ count: z.number(), held: z.number(), amount: z.number() }),
    line: "{held} of {count} orders on hold",
    totals: { total: "amount" }, // the last row of the table
  },
})

useResourceList(orders).summary?.held // number | undefined`

export const noPageTableCode = `<ResourceTable resource={members} rowActions={[changeRole]} onRowOpen={false} inlineActions />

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

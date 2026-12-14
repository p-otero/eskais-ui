# Boards and dashboards

Two screens over a resource that aren't a list: a board, whose cards move between columns, and a dashboard of figures. Both read and write through the resource, so permissions, the tenant, the cache and live updates hold. Don't build either from a `fetch` and local state.

## A board: `defineBoard`

```tsx
// admin/task-board.ts
import { defineBoard, defineResource, defineValues, restService } from "@eskais/app-sdk"
import { z } from "zod"

export const TaskStage = { todo: "todo", doing: "doing", done: "done" } as const

export const taskStage = defineValues(TaskStage, {
  labels: { todo: "To do", doing: "Doing", done: "Done" },
  tones: { doing: "info", done: "success" },
})

const task = z.object({
  id: z.number(),
  title: z.string(),
  stage: z.enum(TaskStage),
  assignee: z.string(),
  due: z.iso.date(),
})
type Task = z.infer<typeof task>

export const tasks = defineResource<Task>()({
  key: "tasks",
  label: { one: "Task", other: "Tasks" },
  schema: task,
  service: restService<Task, number>("/api/tasks"),
  title: (row) => row.title,
  columns: [{ key: "title" }, { key: "stage", values: taskStage }, { key: "assignee" }, { key: "due" }],
})

export const taskBoard = defineBoard(tasks, {
  groupBy: "stage",
  card: ["assignee", "due"],
  wipLimits: { doing: 3 },
})
```

```tsx
// admin/task-board-screen.tsx
import { ResourceBoard } from "@/components/ui/resource-board"

import { taskBoard } from "./task-board"

export function TaskBoardScreen() {
  return <ResourceBoard board={taskBoard} />
}
```

- Moving a card is the record's update of `groupBy`: it shows at once, and a failed write puts the card back with a toast.
- Columns come from `columns`, a workflow's states (`move: orderWorkflow`), the `values` of the `groupBy` column or field, or the schema's enum, worded by `resources.<key>.values` in the catalogs.
- Who may move: the resource's `update` (`can` and the permissions) by default, or `move: { requires: Op.plan }`. A viewer sees the board with its handles off; an agent's `move` fails with the reason.
- Where cards may go: `move: { allowed: { todo: ["doing"], done: [] } }`, or a `defineWorkflow` over the field for transitions with their own rules. A column `allowed` doesn't name goes anywhere.
- A column that asks first: `move: { into: { lost: { input: z.object({ reason: z.string().min(3) }) } } }`. The board opens the form after a drop, a keyboard move or the card's menu, and closing it leaves the card where it was. The answer is saved with the column, in the same update. It takes a transition's `fields`, `defaults`, `confirm`, `label` and `when` too; with a `defineWorkflow`, its transitions' `input` does the same. Never open a dialog of your own from the board, or put the answer on the row.
- A move endpoint: `move: { request: { path: "{id}/move" } }` posts the column by `groupBy`'s name and the input. A `run` of your own gets the input as `context.input`.
- `total: "amount"` adds each column's cards up under its title, as the field's column prints it (`ColumnKind.currency`); past the board's `limit` it says it adds only the loaded cards. `<ResourceBoard moveMenu>` gives each card a menu of columns.
- `wipLimits` refuse a card into a full column, with "Doing is at its limit of 3".
- The board has the table's toolbar: search, filters and saved views, kept in the URL like a list's. `toolbar={false}` takes it out and `filterUi` chooses how the filters show; `view` takes `defineView`'s options (`baseFilter`, `urlPrefix`).
- It reads at most `limit` cards (500 by default) and says so when there are more.
- Your own markup: `useBoard(board)` gives `lists` (each column's cards), `checkMove(row, to)`, `stepTo(row, to)` (its `asks` and `action`, for the form) and `move(row, to, { input })`.
- Agents get the board's group: `cards` (each column's cards), `move` (a card's id, a column and what the column asks, by field) and `open`. A move behind a destructive confirmation is refused: a person makes it.
- A reorder inside a column isn't saved: a board writes only the column. Sort the cards with the view's sort.

## Figures: `defineMetric` and `defineDashboard`

```tsx
// admin/sales-dashboard.ts
import {
  Aggregate,
  Compare,
  defineDashboard,
  defineMetric,
  defineResource,
  MetricFormat,
  restService,
  TimeBucket,
} from "@eskais/app-sdk"
import { z } from "zod"

export const OrderStatus = { open: "open", paid: "paid" } as const

const order = z.object({ id: z.number(), status: z.enum(OrderStatus), total: z.number(), placedAt: z.iso.datetime() })
type Order = z.infer<typeof order>
type OrderFilter = { status?: (typeof OrderStatus)[keyof typeof OrderStatus] }

export const orders = defineResource<Order>()({
  key: "orders",
  label: { one: "Order", other: "Orders" },
  schema: order,
  service: restService<Order, number, OrderFilter>("/api/orders", { aggregate: true }),
  columns: [{ key: "status" }, { key: "total" }, { key: "placedAt" }],
  filters: [{ key: "status" }],
})

export const revenue = defineMetric(orders, {
  id: "revenue",
  aggregate: Aggregate.sum,
  field: "total",
  filter: { status: OrderStatus.paid },
  period: { field: "placedAt", days: 30 },
  compare: Compare.previousPeriod,
  format: MetricFormat.currency,
})

export const byStatus = defineMetric(orders, { id: "byStatus", aggregate: Aggregate.count, groupBy: "status" })

export const perDay = defineMetric(orders, {
  id: "perDay",
  aggregate: Aggregate.count,
  period: { field: "placedAt", days: 30 },
  timeBucket: TimeBucket.day,
})

export const salesDashboard = defineDashboard({ id: "sales", metrics: [revenue, byStatus, perDay] })
```

```tsx
// admin/sales-screen.tsx
import { ResourceDashboard } from "@/components/ui/resource-dashboard"

import { salesDashboard } from "./sales-dashboard"

export function SalesScreen() {
  return <ResourceDashboard dashboard={salesDashboard} />
}
```

- `aggregate` is `Aggregate.count`, `sum`, `avg`, `min` or `max`; `field` is what's summed, and a count without one counts rows.
- `groupBy` draws bars, `timeBucket` (`day`, `week`, `month`, needs `period`) a line, and anything else a stat tile. `layout: [{ metric: "perDay", kind: TileKind.line, span: 2 }]` places them.
- `compare: Compare.previousPeriod` shows the change against the same days before; `invert: true` when lower is better. `target` shows the goal.
- Each tile's title links to its list, filtered like the metric (`metric.url()`).
- A metric needs the resource's `list` permission: a tile the session can't list isn't there.
- Agents read each metric with `value` and open its list with `open`.

### Where it's computed

- In the browser by default: the metric reads the rows with `list` (up to 10,000) and aggregates them. Right for fixtures and in-memory services, and fine for small tables.
- On the server for real data: `restService("/api/orders", { aggregate: true })`. It sends `GET /api/orders?status=paid&aggregate={…}` and reads `{ value, count, groups?, series? }`.
- The backend answers it as the OpenAPI contract (`app-sdk openapi`) describes: after the `list` permission, within the tenant and the route's scope, and only over fields the resource shows (a 422 problem otherwise).
- A backend service with its own `aggregate(query, context)` (a SQL `GROUP BY`) gets the filter with the tenant in it and must apply the resource's row rules itself.

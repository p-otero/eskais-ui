import type { Example } from "../gallery"

export const resourceExamples: readonly Example[] = [
  {
    title: "tickets.ts",
    lead: "Support tickets over a JSON API, newest first, with their priority as a coloured status.",
    code: `export const priority = defineValues({
  low: "Low",
  normal: { label: "Normal", tone: Tone.info },
  urgent: { label: "Urgent", tone: Tone.destructive },
})

export const tickets = defineResource("tickets", {
  one: "Ticket",
  other: "Tickets",
  service: restService("/api/tickets"),
  title: (row) => row.subject,
  description: (row) => row.requesterEmail,
  fields: {
    id: number(),
    subject: text({ label: "Subject", required: true }),
    requesterEmail: text({ label: "From", format: TextFormat.email }),
    priority: choice(priority, { label: "Priority", filter: Filter.multiple }),
    assignee: relation(() => members, { label: "Assignee", show: "name", input: "assigneeId", nullable: true, filter: true }),
    openedAt: datetime({ label: "Opened", relative: true, readOnly: true }),
  },
  defaultSort: [{ field: "openedAt", direction: SortDirection.desc }],
})`,
  },
  {
    title: "inventory.ts",
    lead: "Stock levels before the backend exists: generated rows, the same for the same seed, with a low-stock filter.",
    code: `export const items = defineResource("inventory", {
  one: "Item",
  other: "Items",
  service: memoryService({
    seed: 3,
    count: 200,
    latency: [80, 250], // feels like a network in demos
  }),
  title: (row) => row.sku,
  fields: {
    id: number(),
    sku: text({ label: "SKU", required: true, sortable: true }),
    name: text({ label: "Name", required: true }),
    warehouse: choice(warehouses, { label: "Warehouse", filter: true }),
    onHand: number({ label: "On hand", integer: true, sortable: true, filter: true }), // from one number to another
    unitCost: money({ label: "Unit cost" }),
  },
})`,
  },
  {
    title: "subscriptions.ts",
    lead: "Subscriptions that are archived rather than deleted, with who changed them and a guard on removal.",
    code: `export const subscriptions = defineResource("subscriptions", {
  one: "Subscription",
  other: "Subscriptions",
  service: restService("/api/subscriptions"),
  title: (row) => row.plan,
  fields: {
    id: number(),
    plan: text({ label: "Plan", required: true }),
    status: choice(subscriptionStatus, { label: "Status" }),
  },
  softDelete: true, // Delete archives; Restore brings it back, for people and agents
  audit: { createdAt: "createdAt", updatedAt: "updatedAt", updatedBy: "updatedBy" },
  can: {
    remove: ({ row }) =>
      row?.status !== subscriptionStatus.values.active || { allowed: false, reason: "Cancel the subscription first." },
  },
})`,
  },
  {
    title: "members.ts",
    lead: "Team members read from a directory the app can't write to: no New, Edit or Delete, and an agent learns why.",
    code: `export const members = defineResource("members", {
  one: "Member",
  other: "Members",
  service: readOnlyService({
    list: (query, { signal }) => directory.list(query, { signal }),
    get: (id, { signal }) => directory.get(id, { signal }),
  }),
  title: (row) => row.name,
  description: (row) => row.role,
  fields: {
    id: number(),
    name: text({ label: "Name" }),
    role: text({ label: "Role" }),
    team: text({ label: "Team" }),
  },
  staleTime: 10 * 60_000, // a directory changes rarely
})`,
  },
]

export const viewExamples: readonly Example[] = [
  {
    title: "orders-views.tsx",
    lead: "Tabs over the orders list, each with its count, and presets a person applies from the views bar.",
    code: `<ResourcePage
  resource={orders}
  view={{
    scopes: [
      { id: "open", label: "Open", filter: { status: [orderStatus.values.pending, orderStatus.values.paid] }, count: true },
      { id: "shipped", label: "Shipped", filter: { status: [orderStatus.values.shipped] } },
    ],
    presets: [
      { id: "big", label: "Biggest first", state: { sort: [{ field: "total", direction: SortDirection.desc }] } },
    ],
  }}
/>`,
  },
  {
    title: "tenant-view.ts",
    lead: "An invoices list that always stays inside the signed-in company, whatever the person filters.",
    code: `const { view } = useView(invoices, undefined, {
  baseFilter: { companyId: session.tenant }, // applies to every query, never shows as a chip
  size: 50,
  urlPrefix: "inv.", // ?inv.status=overdue: two lists on one page keep their own params
})
const list = useResourceList(invoices, { view })`,
  },
  {
    title: "shared-views.ts",
    lead: "Saved views of the approvals queue shared with the team, stored by your API instead of this browser.",
    code: `const approvalViews: ViewStore<ApprovalFilter> = {
  list: (resource, { signal }) => api.get(\`/api/views?resource=\${resource}\`, { signal }),
  save: (view, { signal }) => api.put(\`/api/views/\${view.id}\`, view, { signal }),
  remove: (id, { signal }) => api.delete(\`/api/views/\${id}\`, { signal }),
}

<ResourcePage resource={approvals} view={{ store: approvalViews }} />

// Agents use the same views: applyView, saveView, updateView, renameView, setDefaultView`,
  },
]

export const feedExamples: readonly Example[] = [
  {
    title: "ticket-activity.tsx",
    lead: "The latest replies on a ticket, ten at a time, in the record's side column.",
    code: `function TicketActivity({ ticketId }: { ticketId: number }) {
  const feed = useResourceFeed(replies, {
    filter: { ticketId },
    sort: [{ field: "sentAt", direction: SortDirection.desc }],
    size: 10,
  })
  return (
    <>
      {feed.rows.map((reply) => <Reply key={reply.id} reply={reply} />)}
      {feed.hasMore ? <Button loading={feed.isLoadingMore} onClick={feed.loadMore}>{labels.loadMore}</Button> : null}
    </>
  )
}`,
  },
  {
    title: "stock-movements.tsx",
    lead: "An item's stock movements on a phone, read by cursor and refreshed every half minute while shown.",
    code: `const feed = useResourceFeed(movements, {
  filter: { sku: item.sku },
  size: 20,
  refresh: { interval: 30_000, newRows: NewRows.show },
})
// feed.error is a ServiceError: show it with useErrorText() and a feed.refetch() button`,
  },
]

export const concurrencyExamples: readonly Example[] = [
  {
    title: "price-list.ts",
    lead: "Two people editing one product's price: the second save opens the conflict dialog, field by field.",
    code: `export const products = defineResource("products", {
  // …
  service: restService("/api/products"),
  concurrency: { version: (row) => row.updatedAt }, // sent as If-Match
})`,
  },
  {
    title: "contracts.ts",
    lead: "Contracts with a version number the server increments on every write.",
    code: `export const contracts = defineResource("contracts", {
  // …
  service: restService("/api/contracts"),
  concurrency: { version: (row) => row.version },
})

// A custom save keeps the version it read and settles a conflict by taking their notes
const { row, version } = useResource(contracts, id)
await update(id, values, { version }).catch((error) => {
  if (!isEditConflict<Contract>(error)) throw error
  return update(id, mergeConflict(error, { notes: ConflictChoice.theirs }), { version: contracts.versionOf(error.current) })
})`,
  },
]

export const optimisticExamples: readonly Example[] = [
  {
    title: "assign-ticket.ts",
    lead: "Taking a ticket shows you as its assignee at once, in the list, the queue count and the record.",
    code: `export const takeTicket = defineAction(tickets, {
  id: "tickets.take",
  label: "Take",
  run: (ticket, _input, context) => tickets.service.update(ticket.id, { assigneeId: me.id }, context),
  optimistic: (row) => ({ ...row, assignee: me }),
})`,
  },
  {
    title: "approve-expense.ts",
    lead: "Approving an expense report; if the server refuses, every copy goes back and the toast says it was undone.",
    code: `export const approveExpense = defineBulkAction(expenses, {
  id: "expenses.approve",
  label: "Approve",
  can: ({ has }) => has(Permission.expensesApprove),
  batch: (rows, _input, context) => api.approveExpenses(rows.map((row) => row.id), context),
  optimistic: (row) => ({ ...row, status: expenseStatus.values.approved }),
  invalidates: [budgets], // the team's remaining budget reloads after it succeeds
})`,
  },
  {
    title: "toggle-flag.tsx",
    lead: "A plain update from a switch: a product's visibility in the shop.",
    code: `const { update } = useResourceMutations(products)
<Switch checked={product.visible} onCheckedChange={(visible) => update(product.id, { visible }, { optimistic: true })} />`,
  },
]

export const refreshExamples: readonly Example[] = [
  {
    title: "support-queue.ts",
    lead: "A support queue that agents keep open all day: new tickets wait behind a button instead of moving the rows.",
    code: `export const tickets = defineResource("tickets", {
  // …
  refresh: { interval: 15_000, onFocus: true, newRows: NewRows.hold },
})`,
  },
  {
    title: "reference-data.ts",
    lead: "Tax rates that change a few times a year: fresh for an hour, never polled.",
    code: `export const taxRates = defineResource("tax-rates", {
  // …
  refresh: { interval: false, onFocus: false, staleTime: 60 * 60_000 },
})`,
  },
]

import type { Example } from "../gallery"

export const resourceExamples: readonly Example[] = [
  {
    title: "tickets.ts",
    lead: "Support tickets over a JSON API, newest first, with their priority as a coloured status.",
    code: `export const Priority = { low: "low", normal: "normal", urgent: "urgent" } as const

export const tickets = defineResource<Ticket>()({
  key: "tickets",
  schema: ticket,
  service: restService<Ticket, number>("/api/tickets"),
  title: (row) => row.subject,
  description: (row) => row.requesterEmail,
  columns: [
    { key: "subject", mobile: MobileSlot.title },
    { key: "priority", as: ColumnKind.status, tones: { urgent: Tone.destructive, normal: Tone.info, low: Tone.neutral } },
    { key: "assignee" },
    { key: "openedAt", as: ColumnKind.relativeTime, sortable: true },
  ],
  filters: [{ key: "priority", as: FilterKind.multiSelect }, { key: "assignee" }],
  defaultSort: [{ field: "openedAt", direction: SortDirection.desc }],
  relations: { assignee: belongsTo(() => members, { key: "assigneeId" }) },
})`,
  },
  {
    title: "inventory.ts",
    lead: "Stock levels before the backend exists: generated rows, the same for the same seed, with a low-stock filter.",
    code: `export const items = defineResource<Item>()({
  key: "inventory",
  schema: item,
  service: memoryService(item, {
    seed: 3,
    count: 200,
    latency: [80, 250], // feels like a network in demos
    generate: { warehouse: (rng) => rng.pick(["Madrid", "Lyon", "Porto"]) },
  }),
  title: (row) => row.sku,
  columns: [
    { key: "sku", sortable: true },
    { key: "name" },
    { key: "onHand", as: ColumnKind.number, align: Align.end, sortable: true },
    { key: "unitCost", as: ColumnKind.currency, align: Align.end },
  ],
  filters: [{ key: "warehouse", as: FilterKind.select }, { key: "onHand", as: FilterKind.numberRange }],
})`,
  },
  {
    title: "subscriptions.ts",
    lead: "Subscriptions that are archived rather than deleted, with who changed them and a guard on removal.",
    code: `export const subscriptions = defineResource<Subscription>()({
  key: "subscriptions",
  schema: subscription,
  service: restService("/api/subscriptions"),
  title: (row) => row.plan,
  softDelete: true, // Delete archives; Restore brings it back, for people and agents
  audit: { createdAt: "createdAt", updatedAt: "updatedAt", updatedBy: "updatedBy" },
  can: (action, row) =>
    action === ResourceAction.remove && row?.status === SubscriptionStatus.active
      ? { allowed: false, reason: msg("subscriptions.cancelFirst") }
      : true,
})`,
  },
  {
    title: "members.ts",
    lead: "Team members read from a directory the app can't write to: no New, Edit or Delete, and an agent learns why.",
    code: `export const members = defineResource<Member>()({
  key: "members",
  schema: member,
  service: readOnlyService({
    list: (query, { signal }) => directory.list(query, { signal }),
    get: (id, { signal }) => directory.get(id, { signal }),
  }),
  title: (row) => row.name,
  description: (row) => row.role,
  columns: [{ key: "name", as: ColumnKind.avatar }, { key: "role" }, { key: "team" }],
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
      { id: "open", label: msg("orders.scopes.open"), filter: { status: [OrderStatus.pending, OrderStatus.paid] }, count: true },
      { id: "shipped", label: msg("orders.scopes.shipped"), filter: { status: [OrderStatus.shipped] } },
    ],
    presets: [
      { id: "big", label: msg("orders.presets.big"), state: { sort: [{ field: "total", direction: SortDirection.desc }] } },
    ],
  }}
/>`,
  },
  {
    title: "tenant-view.ts",
    lead: "An invoices list that always stays inside the signed-in company, whatever the person filters.",
    code: `const { view } = useView(invoices, undefined, {
  baseFilter: { companyId: session.organization }, // applies to every query, never shows as a chip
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
    code: `export const products = defineResource<Product>()({
  key: "products",
  service: restService<Product, number>("/api/products"),
  concurrency: { version: (row) => row.updatedAt }, // sent as If-Match
})`,
  },
  {
    title: "contracts.ts",
    lead: "Contracts with a version number the server increments on every write.",
    code: `export const contracts = defineResource<Contract>()({
  key: "contracts",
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
    code: `export const takeTicket = defineAction<Ticket>({
  id: "tickets.take",
  resource: tickets,
  scope: ActionScope.row,
  run: (target, _input, context) => tickets.service.update(idOf(target), { assigneeId: me.id }, context),
  optimistic: (row) => ({ ...row, assigneeId: me.id }),
})`,
  },
  {
    title: "approve-expense.ts",
    lead: "Approving an expense report; if the server refuses, every copy goes back and the toast says it was undone.",
    code: `export const approveExpense = defineAction<Expense>({
  id: "expenses.approve",
  resource: expenses,
  scope: [ActionScope.row, ActionScope.bulk],
  requires: Op.approve,
  run: (target, _input, context) => api.approveExpenses(idsOf(target), context),
  optimistic: (row) => ({ ...row, status: ExpenseStatus.approved }),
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
    code: `export const tickets = defineResource<Ticket>()({
  key: "tickets",
  refresh: { interval: 15_000, onFocus: true, newRows: NewRows.hold },
})`,
  },
  {
    title: "reference-data.ts",
    lead: "Tax rates that change a few times a year: fresh for an hour, never polled.",
    code: `export const taxRates = defineResource<TaxRate>()({
  key: "tax-rates",
  refresh: { interval: false, onFocus: false, staleTime: 60 * 60_000 },
})`,
  },
]

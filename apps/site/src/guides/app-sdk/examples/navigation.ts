import type { Example } from "../gallery"

export const permissionExamples: readonly Example[] = [
  {
    title: "helpdesk-tickets.ts",
    lead: "A helpdesk where agents reply to their own tickets, leads to any, and only admins delete.",
    code: `export const Permission = {
  ticketsUpdateAny: "tickets.updateAny",
  ticketsUpdateOwn: "tickets.updateOwn",
  ticketsRemove: "tickets.remove",
  ticketsReassign: "tickets.reassign",
} as const

export const tickets = defineResource("tickets", {
  // …
  can: {
    remove: ({ has }) => has(Permission.ticketsRemove),
    update: ({ row, has, user }) => {
      if (row?.status === ticketStatus.values.closed) return { allowed: false, reason: "The ticket is closed." }
      if (has(Permission.ticketsUpdateAny)) return true
      const own = row === undefined || row.assigneeId === user?.id
      return (own && has(Permission.ticketsUpdateOwn)) || { allowed: false, reason: "Only the assignee or a lead can reply." }
    },
  },
})

export const reassign = defineAction(tickets, { id: "tickets.reassign", label: "Reassign", can: ({ has }) => has(Permission.ticketsReassign) || Hidden, … })`,
  },
  {
    title: "blocked-customer.ts",
    lead: "No refund for a blocked customer, whatever the person may do: the row the server sends says so.",
    code: `export const refund = defineAction(orders, {
  id: "orders.refund",
  label: "Refund",
  can: ({ has, row }) =>
    has(Permission.ordersRefund) && (!row?.customerBlocked || { allowed: false, reason: "The customer is blocked." }),
  request: { path: "{id}/refund" },
})`,
  },
  {
    title: "margin-column.ts",
    lead: "Finance sees the margin; everyone else never gets it: no column, no form field, nothing in exports.",
    code: `const finance = ({ has }: CanContext) => has(Permission.productsMargin) || Hidden

export const products = defineResource("products", {
  // …
  fields: {
    id: number(),
    name: text({ label: "Name", required: true }),
    price: money({ label: "Price", required: true }),
    margin: number({ label: "Margin", can: finance }),
  },
})

// GET /me sends the names the person holds: ["products.read", "products.margin"]
export const app = defineApp({ resources: [products], permissions: Permission })`,
  },
  {
    title: "own-button.tsx",
    lead: "A button of your own asks the same app, so it agrees with the blocks and the route handler.",
    code: `function RefundButton({ order }: { order: Order }) {
  const { decision, run } = useAction(refund, { on: order })
  const refused = decision.kind === DecisionKind.denied ? decision.reason : undefined
  return (
    <Button disabled={refused !== undefined} focusableWhenDisabled tooltip={refused} onClick={() => run()}>
      Refund
    </Button>
  )
}`,
  },
]

export const navExamples: readonly Example[] = [
  {
    title: "helpdesk-nav.ts",
    lead: "A helpdesk's sidebar: the queue with its unassigned count, reports for leads, and a folded admin group.",
    code: `export const nav = defineNav({
  items: [
    {
      group: "work",
      label: "Work",
      items: [
        navItem(tickets, { shortcut: "g t", badge: count(tickets, { assigneeId: null }, { tone: Tone.warning }) }),
        navItem(customers, { shortcut: "g c" }),
      ],
    },
    { group: "admin", label: "Admin", collapsible: true, items: [navItem(members), navItem(macros)] },
  ],
})`,
  },
  {
    title: "own-pages.ts",
    lead: "Pages of your own beside the resources: a dashboard and reports only some roles open.",
    code: `{ id: "dashboard", label: "Dashboard", icon: LayoutDashboardIcon, to: "/dashboard", shortcut: "g d" },
{ id: "reports", label: "Reports", icon: ChartIcon, to: "/reports", can: ({ has }) => has(Permission.reportsRead) },
settingsItem(preferences, { to: "/settings", can: ({ has }) => has(Permission.settingsRead) }),`,
  },
  {
    title: "mobile-bar.ts",
    lead: "A warehouse app on phones: picking and stock in the bottom bar, the rest behind More.",
    code: `items: [
  navItem(pickLists, { mobile: { order: 1 } }),
  navItem(items, { mobile: { order: 2 } }),
  navItem(suppliers), // sidebar and palette only
]`,
  },
  {
    title: "nested.ts",
    lead: "Inventory with locations under it; the breadcrumb names the record from its resource's title.",
    code: `navItem(warehouses, {
  children: [navItem(locations), navItem(transfers)],
}) // /warehouses/3 reads "Inventory › North dock" through defineResource's title: (warehouse) => warehouse.name`,
  },
]

export const shortcutExamples: readonly Example[] = [
  {
    title: "ticket-shortcuts.ts",
    lead: "Helpdesk keys: c for a new ticket, and mod+enter to send a reply, only while one is open.",
    code: `export const shortcuts = defineShortcuts([
  {
    id: "tickets.new",
    keys: "c",
    label: "New ticket",
    group: "Tickets",
    run: ({ router }) => router?.navigate(tickets.paths.create()),
  },
  {
    id: "tickets.send",
    keys: "mod+enter", // fires in fields too, since it has a modifier
    label: "Send the reply",
    group: "Tickets",
    can: () => (composer.open ? true : { allowed: false, reason: "No reply is open." }),
    run: () => composer.send(),
    palette: false,
  },
])`,
  },
  {
    title: "resource-shortcuts.ts",
    lead: "Each list's own keys, declared on the resource, joined to the manifest by navItem.",
    code: `export const invoices = defineResource("invoices", {
  // …
  shortcuts: { list: "g i", create: "n" },
})`,
  },
  {
    title: "run-from-code.ts",
    lead: "A toolbar button that runs the same command as the key, and says why when it can't.",
    code: `const answer = nav.shortcuts().run("tickets.send") // true, or { allowed: false, reason }
if (answer !== true) toast.info(answer.reason)

// In development: two owners of one key
nav.shortcuts().conflicts() // [{ keys: "c", ids: ["tickets.new", "customers.new"] }]`,
  },
]

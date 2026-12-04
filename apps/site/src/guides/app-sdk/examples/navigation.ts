import type { Example } from "../gallery"

export const permissionExamples: readonly Example[] = [
  {
    title: "helpdesk-permissions.ts",
    lead: "A helpdesk where agents work their own tickets, leads work any, and only admins delete.",
    code: `export const Op = { read: "read", reply: "reply", assign: "assign", remove: "remove" } as const
export const Role = { admin: "admin", lead: "lead", agent: "agent" } as const

export const permissions = definePermissions({
  operations: Op,
  uses: {
    [ResourceAction.list]: Op.read,
    [ResourceAction.update]: Op.reply,
    [ResourceAction.remove]: Op.remove,
    "tickets.reassign": Op.assign, // an action's id
  },
  roles: (claims: Claims) => claims.role,
  rules: {
    roles: {
      [Role.admin]: { read: true, reply: true, assign: true, remove: true },
      [Role.lead]: { read: true, reply: true, assign: true },
      [Role.agent]: { read: true, reply: true },
    },
    resources: {
      tickets: {
        reply: (ctx, row?: Ticket) =>
          row === undefined || row.assigneeId === ctx.claims.userId || ctx.roles.includes(Role.lead) ||
          { allowed: false, reason: msg("tickets.notYours") },
      },
    },
  },
})`,
  },
  {
    title: "grants.ts",
    lead: "Permissions the server grants per resource in the session's claims, instead of fixed roles.",
    code: `export const permissions = definePermissions({
  operations: Op,
  uses: { [ResourceAction.list]: Op.read, [ResourceAction.update]: Op.write, [ResourceAction.export]: Op.export },
  // { invoices: ["read", "export"], "*": ["read"] } from your API's token
  grants: (claims: { grants: Grants<Op> }) => claims.grants,
})`,
  },
  {
    title: "margin-column.ts",
    lead: "Finance sees the margin column and field; everyone else never gets it, not even in exports.",
    code: `export const products = defineResource<Product>()({
  key: "products",
  columns: [{ key: "name" }, { key: "price" }, { key: "margin", as: ColumnKind.number, requires: Op.finance }],
  fields: [{ key: "name" }, { key: "price" }, { key: "margin", requires: Op.finance }],
})`,
  },
  {
    title: "own-button.tsx",
    lead: "A button of your own asks the same session, so it agrees with the blocks and the route handler.",
    code: `function RefundButton({ order }: { order: Order }) {
  const allowed = usePermission(Op.refund, { resource: orders, row: order })
  return (
    <Button disabled={allowed !== true} focusableWhenDisabled tooltip={allowed === true ? undefined : allowed.reason}>
      {t("refund")}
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
      label: msg("nav.work"),
      items: [
        navItem(tickets, { shortcut: "g t", badge: count(tickets, { assigneeId: null }, { tone: Tone.warning }) }),
        navItem(customers, { shortcut: "g c" }),
      ],
    },
    { group: "admin", label: msg("nav.admin"), collapsible: true, items: [navItem(members), navItem(macros)] },
  ],
})`,
  },
  {
    title: "own-pages.ts",
    lead: "Pages of your own beside the resources: a dashboard and reports only some roles open.",
    code: `{ id: "dashboard", label: msg("nav.dashboard"), icon: LayoutDashboardIcon, to: "/dashboard", shortcut: "g d" },
{ id: "reports", label: msg("nav.reports"), icon: ChartIcon, to: "/reports", can: "reports.read", keywords: ["kpi"] },
settingsItem(preferences, { to: "/settings", can: "settings.read" }),`,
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
    lead: "Inventory with locations under it; the breadcrumb names the record from its title.",
    code: `navItem(warehouses, {
  children: [navItem(locations), navItem(transfers)],
  crumb: async ({ id }) => (await warehouses.service.get(Number(id), { signal: AbortSignal.timeout(5000) })).name,
})`,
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
    label: msg("shortcuts.newTicket"),
    group: msg("shortcuts.tickets"),
    run: ({ router }) => router?.navigate(tickets.paths.create()),
  },
  {
    id: "tickets.send",
    keys: "mod+enter", // fires in fields too, since it has a modifier
    label: msg("shortcuts.sendReply"),
    group: msg("shortcuts.tickets"),
    when: () => (composer.open ? true : { allowed: false, reason: "No reply is open." }),
    run: () => composer.send(),
    palette: false,
  },
])`,
  },
  {
    title: "resource-shortcuts.ts",
    lead: "Each list's own keys, declared on the resource, joined to the manifest by navItem.",
    code: `export const invoices = defineResource<Invoice>()({
  key: "invoices",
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

import { A, Article, Code, DocTable, DocTitle, H2, P, Pre, Ul } from "../docs/prose"

const install = `npm install @eskais/app-sdk @tanstack/react-query zod
npx shadcn@latest add @eskais/resource-page @eskais/nav-shell @eskais/nav-breadcrumb`

const resource = `import { ColumnKind, defineResource, FilterKind, memoryService, MobileSlot, ResourceAction } from "@eskais/app-sdk"
import { z } from "zod"

export const CustomerStatus = { active: "active", blocked: "blocked" } as const

const customer = z.object({
  id: z.number(),
  name: z.string().min(1).max(120).meta({ title: "Name" }),
  email: z.email().meta({ title: "Email" }),
  status: z.enum(CustomerStatus),
  createdAt: z.iso.datetime(),
})

export const customers = defineResource<z.infer<typeof customer>>()({
  key: "customers",
  label: { one: "Customer", other: "Customers" },
  schema: customer,
  service: import.meta.env.DEV ? memoryService(customer, { seed: 7, count: 300 }) : restService("/api/customers"),
  title: (c) => c.name,
  columns: [
    { key: "name", sortable: true, mobile: MobileSlot.title },
    { key: "status", as: ColumnKind.status, tones: { [CustomerStatus.active]: Tone.success, [CustomerStatus.blocked]: Tone.destructive } },
  ],
  filters: [{ key: "status", as: FilterKind.select }],
  can: (action, row) =>
    action === ResourceAction.remove && row?.status === CustomerStatus.active
      ? { allowed: false, reason: "Block the customer first." }
      : true,
})`

const screen = `import { dataLabelsEn, hashRouter } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { createDataClient } from "@/components/ui/server-data"
import { ResourcePage } from "@/components/ui/resource-page"

<DataLayer client={createDataClient()} router={hashRouter()} labels={dataLabelsEn}>
  <ResourcePage resource={customers} />
</DataLayer>`

const nav = `import { count, defineNav, localPreferences, navItem, tanstackRouter } from "@eskais/app-sdk"
import { tanstackRoutes } from "@/components/ui/resource-routes"

export const nav = defineNav({
  router: tanstackRouter(() => router), // the router is created from nav.routes() below
  session,
  preferences: localPreferences("backoffice"),
  routes: tanstackRoutes({ parent: () => rootRoute, client }),
  items: [
    { group: "operations", label: "Operations", items: [
      navItem(customers, { shortcut: "g c" }),
      navItem(orders, { badge: count(orders, { status: OrderStatus.pending }) }),
    ] },
  ],
})

const routeTree = rootRoute.addChildren([...nav.routes()]) // /customers, /customers/new, /customers/$id, /customers/$id/edit
const router = createRouter({ routeTree })`

const action = `export const blockCustomer = defineAction<Customer>({
  id: "customers.block",
  label: "Block",
  resource: customers,
  scope: [ActionScope.row, ActionScope.bulk],
  confirm: { tone: Tone.destructive, description: "Blocks the customer" },
  can: (c) => (c?.status === CustomerStatus.blocked ? { allowed: false, reason: "Already blocked." } : true),
  run: (target, _input, { signal }) => api.block(idsOf(target), { signal }),
  optimistic: (c) => ({ ...c, status: CustomerStatus.blocked }),
})

<ResourcePage resource={customers} rowActions={[blockCustomer]} bulkActions={[blockCustomer]} />`

export default function AppSdk() {
  return (
    <Article>
      <DocTitle
        eyebrow="Guides"
        title="App SDK"
        description="Describe your data and what can be done with it; the resource and nav blocks give you the screens: lists, forms, records, navigation, actions and permissions."
      />

      <H2 id="layers">Three layers</H2>
      <P>
        <Code>@eskais/app-sdk</Code> is an npm package with no React and no dependencies: <Code>defineResource</Code>,{" "}
        <Code>defineAction</Code>, <Code>defineView</Code>, <Code>defineNav</Code>, the <Code>ResourceService</Code>{" "}
        contract and its adapters. <Code>@eskais/app-sdk/react</Code> adds the hooks and <Code>DataLayer</Code> on
        TanStack Query, sharing the cache of <A to="/docs/components/server-data">server-data</A>. The blocks,{" "}
        <Code>Resource…</Code> and <Code>Nav…</Code>, are registry items you copy and own, built on{" "}
        <A to="/docs/components/server-data-table">ServerDataTable</A>, <A to="/docs/components/form">Form</A> and{" "}
        <A to="/docs/components/shell">Shell</A>. Eskais UI never imports App SDK.
      </P>
      <Pre code={install} language="bash" />

      <H2 id="resource">A resource</H2>
      <P>
        A resource names a service and a schema. Columns, fields and filters left out come from the Zod schema through
        its JSON Schema; <Code>memoryService</Code> fills it with rows generated from that schema, the same for the same
        seed, so a screen works before there is a backend.
      </P>
      <Pre code={resource} />

      <H2 id="screen">A screen</H2>
      <P>
        <Code>DataLayer</Code> gives every block the session, the router, the labels and the query client. There is no
        default copy in any language: pass <Code>dataLabelsEn</Code>, <Code>dataLabelsEs</Code> or your own.
      </P>
      <Pre code={screen} />
      <Ul>
        <li>
          The list keeps its filter, search, sort and page in the URL; saved views stay in the browser (marked so) until
          you pass a <Code>ViewStore</Code>.
        </li>
        <li>
          Create and edit open in a dialog by default; <Code>ResourceFormMode.page</Code> uses real paths,{" "}
          <Code>/customers/new</Code> and <Code>/customers/7/edit</Code>, never search params.
        </li>
        <li>Every list, record and count of a resource refreshes after a change to it.</li>
      </Ul>

      <H2 id="actions">Actions and permissions</H2>
      <P>
        <Code>can</Code> on the resource and the session&apos;s <Code>can</Code> decide what shows and what runs. A
        refusal carries its reason: the button is off with it in a tooltip, and an agent&apos;s step fails with it.
      </P>
      <Pre code={action} />

      <H2 id="navigation">Navigation and routes</H2>
      <P>
        One manifest feeds the sidebar, the bottom bar, the breadcrumb, the palette and <Code>document.title</Code>.
        With TanStack Router, <Code>tanstackRoutes</Code> from the <Code>resource-routes</Code> item builds each
        resource&apos;s routes; <Code>resourceRoute.edit(customers)</Code> fits a file route, and{" "}
        <Code>npx app-sdk routes --from @/resources --resource customers</Code> writes the four files. Without a router
        library, <Code>hashRouter()</Code> or <Code>historyRouter()</Code>, and <Code>ResourcePage</Code> resolves its
        own paths.
      </P>
      <Pre code={nav} />

      <H2 id="agents">Agents</H2>
      <DocTable
        label="What agents can do"
        head={["Group", "Actions", "Refusals"]}
        rows={[
          [
            <Code key="g">Customer records</Code>,
            "list, get, create, update, restore, export",
            "create isn't available: <can's reason>.; update was refused: the record changed since it was read.",
          ],
          [<Code key="g">Remove customers</Code>, "remove (needs a person)", "remove isn't available: <can's reason>."],
          [
            <Code key="g">Customers list</Code>,
            "filter, search, sort, page, applyView, saveView, select, selectAllMatching, clearSelection",
            "filter isn't available: no filter named \"x\".; page isn't available: there are 4 pages.",
          ],
          [
            <Code key="g">customers.block</Code>,
            "run({ target, input })",
            "customers.block isn't available: <reason>.",
          ],
          [<Code key="g">Pages</Code>, "navigate, pin, unpin, pages", 'navigate isn\'t available: no page named "x".'],
        ]}
      />
      <P>
        Each refusal ends with the tag <A to="/docs/agents">parseActionRefusal</A> reads, as every Eskais component
        does.
      </P>
    </Article>
  )
}

import { backends, more, relations, session } from "./app-sdk-samples"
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

const nextPage = `// app/(admin)/[[...path]]/page.tsx: a server component
import { dataLabelsEn } from "@eskais/app-sdk"
import { navPage } from "@eskais/app-sdk/next/server"

import { backend } from "@/admin/backend" // services that call the database on the server
import { nav } from "@/admin/nav" // defineNav({ items }) with no router: it loads on the server too
import { AdminScreen } from "@/admin/screen" // "use client": <NavScreen nav={nav} />
import { getSession } from "@/admin/session"

const page = navPage(nav, {
  render: () => <AdminScreen />,
  session: getSession,
  services: backend,
  labels: dataLabelsEn,
})

export default page.Page
export const generateMetadata = page.generateMetadata`

const nextSessionCode = `// admin/session.ts
import { createSession } from "@eskais/app-sdk"
import { nextSession } from "@eskais/app-sdk/next/server"

export const getSession = nextSession(async ({ cookies }) => {
  const user = await verify(cookies.get("session")?.value) // your auth library
  return user ? createSession({ user, can: canFor(user.role) }) : undefined
})`

const nextProviders = `// admin/providers.tsx: app/(admin)/layout.tsx reads the session and renders it with the user
"use client"
import { createSession, dataLabelsEn } from "@eskais/app-sdk"
import { useNextRouter } from "@eskais/app-sdk/next"
import { DataLayer, useRoutedNav } from "@eskais/app-sdk/react"

function AdminShell({ children }) {
  const routed = useRoutedNav(nav) // the manifest over the DataLayer's router
  return (
    <NavShell nav={routed} documentTitle={false}>
      <NavBreadcrumb nav={routed} />
      {children}
    </NavShell>
  )
}

export function AdminProviders({ user, children }) {
  const router = useNextRouter()
  const [client] = useState(() => createDataClient())
  const session = useMemo(() => createSession({ user, can: canFor(user.role) }), [user])
  return (
    <DataLayer client={client} session={session} router={router} labels={dataLabelsEn}>
      <AdminShell>{children}</AdminShell>
    </DataLayer>
  )
}`

const nextHandler = `// app/api/customers/[[...id]]/route.ts
import { resourceHandler } from "@eskais/app-sdk/next/server"

export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(customers, {
  service: backend.customers,
  session: getSession,
})

// customers.ts, shared: in the browser the resource calls that route
service: restService("/api/customers")`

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

      <H2 id="backends">Backends and sessions</H2>
      <P>
        A service is the contract a screen reads: <Code>restService</Code> for most JSON APIs,{" "}
        <Code>springService</Code> for Spring Boot with Spring Data&apos;s <Code>Pageable</Code>, or your own class.
      </P>
      <Pre code={backends} />
      <P>
        A session only reads who is signed in and what they may do. <Code>fromCasl</Code> takes a CASL ability, and{" "}
        <Code>betterAuthSession</Code> Better Auth&apos;s session, asking your access control&apos;s roles, without a
        dependency on either library.
      </P>
      <Pre code={session} />

      <H2 id="more">Views, shortcuts, creating and importing</H2>
      <Ul>
        <li>
          The table&apos;s views bar saves the filter, search, sort and columns as a named view, says
          &ldquo;Modified&rdquo; when the state moves away from it, and saves changes, renames, deletes or makes it the
          default, which applies when the list opens untouched.
        </li>
        <li>
          Pages, resources and actions declare shortcuts: the palette, buttons and menus show them, they run while their
          screen is on, never while typing in a field, and two owners of one key are reported in development.
        </li>
        <li>
          <Code>ResourceCombobox create</Code> offers to create what&apos;s typed, from the text or in a quick-create
          form (<Code>CreateMode.form</Code>), and chooses the new record.
        </li>
        <li>
          <Code>defineImport</Code> reads a CSV file, pairs its columns with fields, previews the rows checked with the
          schema and saves the valid ones in batches, with progress and Stop.
        </li>
        <li>
          Every field kind has its control and its cell: date and time, time, duration, colour, file and image, and
          avatar and link columns.
        </li>
      </Ul>
      <Pre code={more} />

      <H2 id="relations">Relations</H2>
      <P>
        A resource declares how its records join others. Column keys go through them and are typed, so{" "}
        <Code>&quot;customer.country.name&quot;</Code> checks and a wrong path is a type error. When two resources point
        at each other, the <Code>hasMany</Code> side names the other by its key.
      </P>
      <Pre code={relations} />
      <Ul>
        <li>
          Never one request per row. The relations the screen shows go to the service as <Code>query.include</Code> (
          <Code>restService</Code> sends <Code>?include=</Code>, <Code>springService</Code> <Code>?projection=</Code>);
          what the server embeds is used as it is. The rest is read with one <Code>getMany</Code> per relation, in
          chunks of the service&apos;s <Code>batchSize</Code>, through the query cache, and nested relations the same
          way. A service without <Code>getMany</Code> gets one <Code>get</Code> per distinct id and a warning in
          development.
        </li>
        <li>
          A <Code>snapshot</Code> is a copy the record keeps (<Code>customer: {"{ name }"}</Code>): shown without a
          request, and read only for a field it lacks.
        </li>
        <li>
          A <Code>belongsTo</Code> is a link with a preview in tables and records and a combobox that creates in forms;
          a <Code>manyToMany</Code> chips; a <Code>hasMany</Code> a tab on a real path (<Code>/customers/7/orders</Code>
          ) whose New starts with the parent, or with <Code>RowsMode.inline</Code> rows edited and saved with the
          record; an <Code>embeds</Code> nested fields or rows.
        </li>
        <li>
          Filtering by a relation uses its combobox (<Code>customerId in […]</Code>); sorting by a related field needs{" "}
          <Code>capabilities.relationSort</Code>. Changing a record refreshes the lists that show it. A relation the
          session can&apos;t read shows the id, or hides, and its combobox is off.
        </li>
      </Ul>
      <DocTable
        label="How relations map to a backend"
        head={["Backend", "Embedded (include)", "Batch (getMany)"]}
        rows={[
          ["SQL", "JOIN the included tables", "WHERE id IN (…)"],
          ["Prisma", "findMany({ include: { customer: true } })", "findMany({ where: { id: { in: ids } } })"],
          ["Drizzle", "db.query.orders.findMany({ with: { customer: true } })", "inArray(table.id, ids)"],
          ["JPA / Spring Data", "an @EntityGraph picked by ?projection=", "findAllById(ids)"],
          ["MongoDB", "$lookup; subdocuments are embeds, copied fields snapshot", "find({ _id: { $in: ids } })"],
          ["Firestore", "no joins: snapshot copies", 'where(documentId(), "in", chunk), batchSize 30'],
          ["DynamoDB", "single-table items or snapshot copies", "BatchGetItem, batchSize 100"],
        ]}
      />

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
        own paths. A <Code>collapsible</Code> group folds, is remembered in <Code>preferences</Code> and opens by itself
        when the current page is in it.
      </P>
      <Pre code={nav} />

      <H2 id="nextjs">Next.js</H2>
      <P>
        <Code>@eskais/app-sdk/next</Code> adapts the App Router (Next.js 15 or 16), with <Code>next</Code> as an
        optional peer. Paths stay real: <Code>/customers</Code>, <Code>/customers/new</Code>, <Code>/customers/7</Code>{" "}
        and <Code>/customers/7/edit</Code>. One optional catch-all serves every resource of the manifest; on the server
        it finds the screen, fetches its first query with the request&apos;s session and sends it hydrated, so the list
        or the record is in the HTML and shows without a loading state.
      </P>
      <Pre code={nextPage} />
      <Ul>
        <li>
          An unknown path or id is <Code>notFound()</Code>, with a 404; <Code>generateMetadata</Code> titles each screen
          with the resource&apos;s label, &quot;New …&quot;, the record&apos;s title or &quot;Edit …&quot;.
        </li>
        <li>
          Prefer a file per resource? <Code>resourcePage(customers, options)</Code> serves{" "}
          <Code>app/customers/[[...slug]]/page.tsx</Code>, or one folder per screen with{" "}
          <Code>screen: ResourceScreen.edit</Code>.
        </li>
        <li>
          Definitions (<Code>defineResource</Code>, <Code>defineNav</Code>) hold no React state, so server and client
          import the same module. Leave <Code>router</Code> out of <Code>defineNav</Code>: the browser binds it with{" "}
          <Code>useRoutedNav(nav)</Code>. Every block is a client component.
        </li>
      </Ul>
      <P>
        The session comes from the request. <Code>nextSession</Code> reads cookies and headers once per request, for
        pages, metadata and route handlers alike; the layout passes the user to the browser, which builds its own
        session with the same <Code>can</Code>.
      </P>
      <Pre code={nextSessionCode} />
      <P>
        <Code>useNextRouter</Code> reads <Code>usePathname</Code> and <Code>useSearchParams</Code>, so the server and
        the first client render agree. A new path goes through <Code>router.push</Code>; a view&apos;s filter, sort or
        page changes only the query, through the History API, without a server round trip. Render it in a dynamic layout
        (one that reads the session, or calls <Code>connection()</Code>), not under <Code>&lt;Suspense&gt;</Code>: a
        response that starts streaming before <Code>notFound()</Code> stays a 200. Give <Code>NavShell</Code>{" "}
        <Code>documentTitle=&#123;false&#125;</Code> so the metadata keeps the title.
      </P>
      <Pre code={nextProviders} />
      <P>
        On the server, services call the backend directly (<Code>services</Code>). In the browser, the resource&apos;s
        own service calls a route handler: <Code>resourceHandler</Code> answers <Code>restService</Code>&apos;s
        requests, checks the resource&apos;s <Code>can</Code> with the request&apos;s session first, and sends every
        error as an RFC 9457 problem that <Code>restService</Code> reads back into the same <Code>ServiceError</Code>: a
        field error stays on its field, a refusal keeps its reason. Validating the body stays with the backend service,
        as in any API.
      </P>
      <Pre code={nextHandler} />
      <P>
        Saved views and column choices live in the browser, so they load after hydration: the server render and the
        first client render show the same page.
      </P>

      <H2 id="agents">Agents</H2>
      <DocTable
        label="What agents can do"
        head={["Group", "Actions", "Refusals"]}
        rows={[
          [
            <Code key="g">Customer records</Code>,
            "list, get (with related titles), create, update, restore, export, openRelated",
            "create isn't available: <can's reason>.; update was refused: the record changed since it was read.",
          ],
          [<Code key="g">Remove customers</Code>, "remove (needs a person)", "remove isn't available: <can's reason>."],
          [
            <Code key="g">Customers list</Code>,
            "filter, search, sort, page, applyView, saveView, updateView, renameView, setDefaultView, select, selectAllMatching, clearSelection",
            "filter isn't available: no filter named \"x\".; page isn't available: there are 4 pages.",
          ],
          [
            <Code key="g">customers.block</Code>,
            "run({ target, input })",
            "customers.block isn't available: <reason>.",
          ],
          [
            <Code key="g">Delete customers views</Code>,
            "removeView (needs a person)",
            'removeView isn\'t available: no view named "x".',
          ],
          [
            <Code key="g">Quick create country</Code>,
            "create({ text } | { values })",
            "create isn't available: the text is empty.",
          ],
          [
            <Code key="g">Customers import</Code>,
            "import({ rows })",
            "import isn't valid: 2 rows aren't valid: row 1 (email: …).",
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

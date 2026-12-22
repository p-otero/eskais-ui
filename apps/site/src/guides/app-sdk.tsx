import {
  askFor,
  backends,
  contract,
  contractEndpoints,
  customPage,
  install,
  mistake,
  more,
  nav,
  nextHandler,
  nextPage,
  nextProviders,
  nextSessionCode,
  relations,
  resource,
  rowTypes,
  screen,
  session,
  thirdPartyAction,
  thirdPartyResource,
  thirdPartyTab,
  translateCode,
  wordsCode,
} from "./app-sdk-samples"
import { AppSdkAreas } from "./app-sdk/areas"
import { WhichDataLayer } from "./which-data-layer"
import { A, Article, Code, DocTable, DocTitle, H2, P, Pre, Ul } from "../docs/prose"
import { shadcn } from "../release"

export default function AppSdk() {
  return (
    <Article>
      <DocTitle
        eyebrow="App SDK"
        title="App SDK"
        description="Describe your data and what can be done with it; the resource and nav blocks give you the screens, in any React app and over any backend: lists, forms, records, navigation, actions and permissions."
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
      <P>
        It all runs in the browser. Any bundler and any router work, the backend is whatever answers HTTP (
        <A href="#contract">its contract</A> is written for you), and Next.js is an <A href="#nextjs">adapter</A> over
        the same definitions.
      </P>
      <Pre code={install} language="bash" />

      <WhichDataLayer />

      <AppSdkAreas />

      <H2 id="resource">A resource</H2>
      <P>
        A resource is a kind of record: its name, its service and its fields. Each field is one line, and that line is
        all of it: the type, the check, the column, the form&apos;s control and the filter.
      </P>
      <Pre code={resource} />
      <Ul>
        <li>
          The field functions come with the blocks, in <Code>@/components/ui/fields</Code>: <Code>text</Code>,{" "}
          <Code>number</Code>, <Code>money</Code>, <Code>date</Code>, <Code>datetime</Code>, <Code>choice</Code>,{" "}
          <Code>flag</Code>, <Code>relation</Code>, <Code>file</Code>, <Code>lines</Code> and a few more.{" "}
          <Code>data</Code> is a value the row carries and nobody sees: <Code>data&lt;Reasons&gt;()</Code> says its type
          and checks nothing, <Code>data(schema)</Code> checks it.
        </li>
        <li>
          A field shows in the table, the record and the form. <Code>readOnly</Code> leaves it out of the form,{" "}
          <Code>column: false</Code> out of the table.
        </li>
        <li>
          Sorting and filtering are off until a field says <Code>sortable</Code> or <Code>filter</Code>: only you know
          what the backend can do.
        </li>
        <li>
          Without <Code>required</Code> the form lets a field be empty. <Code>nullable</Code> says the backend may send{" "}
          <Code>null</Code>.
        </li>
      </Ul>
      <P>The types come from the fields, so there is no interface to keep in step:</P>
      <Pre code={rowTypes} />
      <P>A wrong name or value doesn&apos;t compile, and the message says which one:</P>
      <Pre code={mistake} />

      <H2 id="screen">A screen</H2>
      <P>
        <Code>DataLayer</Code> gives every block the app acting for its user, the router, the language and the query
        client. The app says its currency and whether the backend sends cents; without it, a <Code>money</Code> field
        doesn&apos;t guess.
      </P>
      <Pre code={screen} />
      <Ul>
        <li>The list has a search, the filters your fields declare and its pages, all kept in the URL.</li>
        <li>
          Create and edit open in a dialog by default; <Code>ResourceFormMode.page</Code> uses real paths,{" "}
          <Code>/customers/new</Code> and <Code>/customers/7/edit</Code>, never search params.
        </li>
        <li>Every list, record and count of a resource refreshes after a change to it.</li>
      </Ul>
      <P>A screen shows what you declare and nothing else. The rest is off until you ask for it, one prop each:</P>
      <Pre code={askFor} />

      <H2 id="words">Words and languages</H2>
      <P>
        A word goes where the thing it names is declared: a field&apos;s <Code>label</Code>, a resource&apos;s{" "}
        <Code>one</Code> and <Code>other</Code>, an action&apos;s <Code>label</Code>. A screen&apos;s own sentences go
        in <Code>defineWords</Code>.
      </P>
      <Pre code={wordsCode} />
      <P>
        Another language is one <Code>translate</Code> per definition. A missing word, one the definition doesn&apos;t
        have or another placeholder doesn&apos;t compile. The package&apos;s own words (buttons, empty states, errors)
        come in five languages; see <A to="/docs/app-sdk-i18n">Languages and formatting</A>.
      </P>
      <Pre code={translateCode} />

      <H2 id="backends">Backends and sessions</H2>
      <P>
        A service is the contract a screen reads: <Code>restService</Code> for most JSON APIs,{" "}
        <Code>springService</Code> for Spring Boot with Spring Data&apos;s <Code>Pageable</Code>, or your own class.
      </P>
      <Pre code={backends} />
      <P>
        The backend decides what a person may do, and says it once in <Code>GET /me</Code>: their{" "}
        <Code>permissions</Code>, by name. The screens read them through <Code>has</Code>, without a dependency on your
        auth library.
      </P>
      <Pre code={session} />

      <H2 id="contract">The backend&apos;s contract</H2>
      <P>
        App SDK puts nothing on the server. <Code>app-sdk openapi</Code> writes what your backend has to answer as an
        OpenAPI 3.1 document, from the same definitions the screens use: give it to whoever builds the backend, generate
        a stub or a mock from it, or compare it in CI.
      </P>
      <Pre code={contract} language="bash" />
      <Ul>
        <li>
          Each resource is described as its service calls it: the names of its filters, search, sort and pages, its
          paths, <Code>If-Match</Code> or the version in the body, the tenant&apos;s header, and the error bodies it
          reads. Without a backend yet, <Code>memoryService</Code> runs the screens and the document has the default
          paths.
        </li>
        <li>
          Exports, aggregates, actions and the endpoints of the app&apos;s stores (the person&apos;s permissions, saved
          views, the audit log, notifications, the session and the tenants) are in it too. Name the ones your backend
          serves in <Code>defineApp</Code>.
        </li>
        <li>
          <Code>openApiDocument(app)</Code> from <Code>@eskais/app-sdk/openapi</Code> is the same as a pure function,
          for a test that holds the document.
        </li>
      </Ul>
      <Pre code={contractEndpoints} />

      <H2 id="more">Views, shortcuts, creating and importing</H2>
      <Ul>
        <li>
          With <Code>savedViews</Code>, the table&apos;s views bar saves the filter, search, sort and columns as a named
          view, says &ldquo;Modified&rdquo; when the state moves away from it, and saves changes, renames, deletes or
          makes it the default, which applies when the list opens untouched.
        </li>
        <li>
          Pages, resources and actions declare shortcuts: the palette, buttons and menus show them, they run while their
          screen is on, never while typing in a field, and two owners of one key are reported in development.
        </li>
        <li>
          A relation with <Code>create: true</Code> offers to create what&apos;s typed, from the text or in a
          quick-create form (<Code>CreateMode.form</Code>), and chooses the new record.
        </li>
        <li>
          <Code>defineImport</Code> reads a CSV or Excel file, pairs its columns with fields, previews the rows checked
          with the fields&apos; rules and saves the valid ones in batches, with progress and Stop.
        </li>
        <li>Every field has its control and its cell: date and time, time, duration, colour, file and image.</li>
      </Ul>
      <Pre code={more} />

      <H2 id="relations">Relations</H2>
      <P>
        A field that points at another resource is a <Code>relation</Code>. <Code>show</Code> is the other&apos;s field
        people read, and <Code>input</Code> the key a save sends the id under. Rows of the record&apos;s own are{" "}
        <Code>lines</Code>, and an object of its own is a <Code>group</Code>.
      </P>
      <Pre code={relations} />
      <Ul>
        <li>
          The row usually carries the related record, <Code>{"{ id, name }"}</Code>, and it&apos;s shown without a
          request. With <Code>load: true</Code> the row carries only the id: the list reads the names in one{" "}
          <Code>getMany</Code>, never one request per row. A service without <Code>getMany</Code> gets one{" "}
          <Code>get</Code> per distinct id and a warning in development.
        </li>
        <li>
          A <Code>relation</Code> is a link with a preview in tables and records and a combobox in forms; with{" "}
          <Code>multiple</Code>, chips. A <Code>hasMany</Code>, under <Code>related</Code>, is a tab on a real path (
          <Code>/customers/7/orders</Code>) whose New starts with the parent, <Code>RowsMode.section</Code> its table
          always in view on the record&apos;s page, or <Code>RowsMode.inline</Code> rows edited and saved with the
          record.
        </li>
        <li>
          A relation with <Code>filter: true</Code> filters with its combobox; sorting by a related field needs{" "}
          <Code>capabilities.relationSort</Code>. Changing a record refreshes the lists that show it. A relation the
          session can&apos;t read shows the id, or hides, and its combobox is off.
        </li>
      </Ul>
      <DocTable
        label="How relations map to a backend"
        head={["Backend", "In the row", "By id (load: true)"]}
        rows={[
          ["SQL", "JOIN the related tables", "WHERE id IN (…)"],
          ["Prisma", "findMany({ include: { customer: true } })", "findMany({ where: { id: { in: ids } } })"],
          ["Drizzle", "db.query.orders.findMany({ with: { customer: true } })", "inArray(table.id, ids)"],
          ["JPA / Spring Data", "an @EntityGraph or a projection", "findAllById(ids)"],
          ["MongoDB", "$lookup, or a copy in the document", "find({ _id: { $in: ids } })"],
          ["Firestore", "no joins: a copy in the document", 'where(documentId(), "in", chunk), batchSize 30'],
          ["DynamoDB", "single-table items or a copy", "BatchGetItem, batchSize 100"],
        ]}
      />

      <H2 id="navigation">Navigation and routes</H2>
      <P>
        One manifest feeds the sidebar, the bottom bar, the breadcrumb, the palette and <Code>document.title</Code>.
        With TanStack Router, <Code>tanstackRoutes</Code> from the <Code>resource-routes</Code> item builds each
        resource&apos;s routes; <Code>resourceRoute.edit(customers)</Code> fits a file route, and{" "}
        <Code>npx app-sdk routes --from @/resources --resource customers</Code> writes the four files. A route you write
        yourself gets the same record states and permission check from <Code>ResourceOwnScreen</Code>, in the{" "}
        <Code>resource-own-screen</Code> item. Without a router library, <Code>hashRouter()</Code> or{" "}
        <Code>historyRouter()</Code>, and <Code>ResourcePage</Code> resolves its own paths. A <Code>collapsible</Code>{" "}
        group folds, is remembered in <Code>preferences</Code> and opens by itself when the current page is in it.
      </P>
      <Pre code={nav} />

      <H2 id="nextjs">Next.js</H2>
      <P>
        With the Next.js adapter, the same definitions and blocks also render on the server. Against a backend you
        don&apos;t write, one command writes the whole wiring: <Code>npx {shadcn} add @eskais/app-next-backend</Code>{" "}
        adds sign-in against the backend&apos;s cookie session, the shell, the catch-all page that fetches each list on
        the server as the person, and the same-origin <Code>/api</Code> proxy. You then edit one file,{" "}
        <Code>admin/resources.ts</Code>, for the first list.
      </P>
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
          <Code>screen: ScreenKind.edit</Code>.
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
        On the server, services call the backend directly (<Code>services</Code>
        ). In the browser, the resource&apos;s own service calls a route handler: <Code>
          resourceHandler
        </Code> answers{" "}
        <Code>restService</Code>
        &apos;s requests, checks the resource&apos;s <Code>can</Code> with the request&apos;s session first, and sends
        every error as an RFC 9457 problem that <Code>restService</Code> reads back into the same{" "}
        <Code>ServiceError</Code>: a field error stays on its field, a refusal keeps its reason. Validating the body
        stays with the backend service, as in any API.
      </P>
      <Pre code={nextHandler} />
      <P>
        Saved views and column choices live in the browser, so they load after hydration: the server render and the
        first client render show the same page.
      </P>

      <H2 id="outside-the-pattern">Outside the pattern</H2>
      <P>
        The blocks cover the common screens; what they don&apos;t, you add next to them without leaving App SDK. A
        service that can only read, an API you call from an action, a tab of someone else&apos;s data or a page of your
        own each take a few lines.
      </P>
      <P>
        A third-party API as a resource: <Code>readOnlyService</Code> takes the reading half of a service. The resource
        refuses every write with its reason, so its buttons don&apos;t show and an agent learns why.
      </P>
      <Pre code={thirdPartyResource} />
      <P>
        An action that calls a third party: <Code>run</Code> does the call, and <Code>invalidates</Code> refreshes the
        other resources it changed, besides its own (a function when they&apos;re defined later).
      </P>
      <Pre code={thirdPartyAction} />
      <P>
        Another system&apos;s data on the record page: <Code>detail</Code> adds tabs (each on its own path, before the{" "}
        <Code>hasMany</Code> tabs), sections after the record&apos;s fields and a side column, and keeps the rest.
      </P>
      <Pre code={thirdPartyTab} />
      <P>
        A page of your own is a nav item with a path and a <Code>screen</Code>. To change one screen of a resource, its
        item&apos;s <Code>screens</Code> take a component for <Code>list</Code>, <Code>create</Code>,{" "}
        <Code>detail</Code> or <Code>edit</Code>. <Code>NavScreen</Code>, <Code>nav.routes()</Code> and{" "}
        <Code>navPage</Code> draw them with the same permission check, title, breadcrumb and prefetch, and a
        record&apos;s component mounts with the record already read.
      </P>
      <Pre code={customPage} />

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
            "filter, search, sort, page, applyView, saveView, updateView, renameView, setDefaultView, select, selectAllMatching, clearSelection, link (the URL of the view now, or of { filter, sort, page })",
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

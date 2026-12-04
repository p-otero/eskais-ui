import {
  action,
  actionDialog,
  backends,
  bulkAction,
  errorsPolicy,
  idempotency,
  reauth,
  customPage,
  approvalCode,
  dialogsCode,
  install,
  messagesJson,
  more,
  nav,
  nextHandler,
  nextIntl,
  nextPage,
  nextProviders,
  nextSessionCode,
  permissionsCode,
  permissionsNext,
  plainLocale,
  refreshCode,
  relations,
  resource,
  screen,
  session,
  shippedJson,
  strictLocale,
  thirdPartyAction,
  thirdPartyResource,
  thirdPartyTab,
} from "./app-sdk-samples"
import { A, Article, Code, DocTable, DocTitle, H2, H3, P, Pre, Ul } from "../docs/prose"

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
        <Code>DataLayer</Code> gives every block the session, the router, the language and the query client. There is no
        default copy in any language: give it a <Code>locale</Code> (see <A href="#i18n">Languages</A>).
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

      <H2 id="i18n">Languages</H2>
      <P>
        The package ships ICU MessageFormat catalogs, <Code>@eskais/app-sdk/locales/en.json</Code> and{" "}
        <Code>es.json</Code>: every generic text, with plurals and the resource&apos;s grammatical gender. Your own
        resources need no text in their definitions: their key and field names are the message keys.
      </P>
      <Pre code={shippedJson} language="json" title="@eskais/app-sdk/locales/es.json (excerpt)" />
      <DocTable
        label="Message keys by convention"
        head={["Key", "What it names"]}
        rows={[
          [<Code key="k">resources.orders.one / other / gender</Code>, "the resource, and which gender branch agrees"],
          [
            <Code key="k">resources.orders.fields.placedAt</Code>,
            "a column, field or filter; a nested object takes its label from label",
          ],
          [
            <Code key="k">resources.orders.values.status.pending</Code>,
            "an enum value in pills, badges, radios and filters",
          ],
          [<Code key="k">resources.orders.actions.cancel</Code>, "the action orders.cancel"],
          [<Code key="k">resources.orders.tabs.tracking</Code>, "a tab, or a section, of the record page"],
        ]}
      />
      <P>
        A string in a definition still wins. Any text of a <Code>define…</Code> (a label, a confirmation, a toast, a
        refusal&apos;s reason, a nav group) can be <Code>msg(&quot;key&quot;)</Code> or a function of <Code>t</Code>,
        worded at render in the <Code>DataLayer</Code>&apos;s language. Without a translation library, merge your JSON
        over the shipped one with <Code>defineLocale</Code>:
      </P>
      <Pre code={messagesJson} language="json" title="messages/es.json" />
      <Pre code={plainLocale} />
      <P>
        With next-intl, put the shipped catalog under a namespace and yours over it, then hand <Code>fromNextIntl</Code>{" "}
        the translator, in the browser and on the server (titles from <Code>generateMetadata</Code>).{" "}
        <Code>fromI18next(i18n)</Code> (with <Code>i18next-icu</Code>) and <Code>fromIntl(intl)</Code> (FormatJS, flat
        keys from <Code>flattenCatalog</Code>) work the same way; none depends on its library.
      </P>
      <Pre code={nextIntl} />
      <P>
        <Code>defineLocale.strict</Code> makes a catalog that misses a key a type error, including each field and enum
        value of the resources you give it. The older <Code>labels</Code> prop with <Code>dataLabelsEn</Code> or{" "}
        <Code>dataLabelsEs</Code> still works, and is deprecated.
      </P>
      <Pre code={strictLocale} />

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

      <H2 id="errors">Errors, retries and feedback</H2>
      <P>
        <Code>defineErrors</Code> classifies every failure by a stable reason (<Code>network</Code>,{" "}
        <Code>timeout</Code>, <Code>unauthorized</Code>, <Code>session-expired</Code>, <Code>forbidden</Code>,{" "}
        <Code>not-found</Code>, <Code>conflict</Code>, <Code>validation</Code>, <Code>rate-limited</Code>,{" "}
        <Code>server</Code>, <Code>unknown</Code>), never by its message. Each reason has a message in the catalog (
        <Code>errors.&lt;reason&gt;</Code>) and a place to show it: a toast, inline, a dialog or nowhere. Adapters read
        a transport&apos;s own errors, and <Code>codes</Code> word the backend&apos;s slugs.
      </P>
      <Pre code={errorsPolicy} />
      <H3 id="errors-reauth">An expired session</H3>
      <P>
        The handler is yours, so it fits Better Auth, Firebase Auth or anything else: a re-login, an MFA step.
        Concurrent calls share one sign-in, and each runs again once after it.
      </P>
      <Pre code={reauth} />
      <H3 id="errors-retries">Retries and idempotency</H3>
      <P>
        Queries retry with backoff on <Code>network</Code>, <Code>timeout</Code>, <Code>rate-limited</Code> and a
        retryable <Code>server</Code> error, and every wait stops when the call&apos;s signal aborts. A write never
        retries unless it&apos;s <Code>Idempotency.idempotent</Code> or <Code>Idempotency.key</Code>, which sends one{" "}
        <Code>idempotencyKey</Code> in the <Code>CallContext</Code>, the same on every retry of the submit and on the
        next submit of the same input after a failure. <Code>restService</Code> sends it as <Code>Idempotency-Key</Code>
        .
      </P>
      <Pre code={idempotency} />
      <H3 id="errors-dialogs">Actions in a dialog</H3>
      <P>
        <Code>useAction</Code> tracks <Code>status</Code> (idle, pending, success, error) and gives a second press the
        running promise. <Code>useActionDialog</Code> adds the open state, keeps the error inside the dialog, closes on
        success (<Code>closeOnSuccess</Code>) and refreshes what the action <Code>invalidates</Code>.
      </P>
      <Pre code={actionDialog} />
      <H3 id="errors-bulk">Bulk actions</H3>
      <P>
        A bulk action reports each row: which changed and which didn&apos;t, with their reasons. The failed rows stay
        selected and only they run again.
      </P>
      <Pre code={bulkAction} />
      <H2 id="permissions">Permissions with your own vocabulary</H2>
      <P>
        <Code>definePermissions</Code> takes the operations your app talks about: read and write, or create, edit,
        delete, export and approve, or anything else, as an <Code>as const</Code> object. <Code>uses</Code> says which
        operation each built-in use needs, <Code>rules.roles</Code> grant operations by role and{" "}
        <Code>rules.resources</Code> narrow them for one resource, per row when a rule is a function. A rule may refuse
        with a reason from the catalog. Its <Code>session</Code> is the <Code>DataLayer</Code>&apos;s, so every block
        asks it: the New button, edit and delete, row and bulk actions, nav entries, columns and fields with{" "}
        <Code>requires</Code>, and the routes.
      </P>
      <Pre code={permissionsCode} />
      <P>
        An action <Code>requires</Code> an operation instead of being asked by its id. With the vocabulary registered,{" "}
        <Code>requires</Code> accepts only your operations, on actions, columns and fields alike.
      </P>
      <Pre code={approvalCode} />
      <Ul>
        <li>
          What isn&apos;t allowed doesn&apos;t show (New, edit, delete, a nav entry, a column or a field) or is off with
          the reason in its tooltip (a row or bulk action that one row refuses); an agent&apos;s step fails with it.
        </li>
        <li>
          A screen the session can&apos;t open shows the catalog&apos;s <Code>forbiddenPage</Code> instead:{" "}
          <Code>NavScreen</Code> checks the path&apos;s use (<Code>list</Code>, <Code>create</Code>, <Code>get</Code>,{" "}
          <Code>update</Code>), and <Code>NavGuard</Code> wraps a page of your own by its nav item. On Next.js,{" "}
          <Code>navPage</Code> doesn&apos;t read its data either.
        </li>
      </Ul>
      <P>
        Permissions often come from the server. <Code>nextPermissionSession</Code> reads the claims once per request for
        pages and route handlers, and its <Code>payload</Code> is plain JSON a server component passes down;{" "}
        <Code>usePermissionSession</Code> rebuilds the session in the browser from the same rules, so a hidden button
        and a refused request agree.
      </P>
      <Pre code={permissionsNext} />

      <H2 id="refresh">Keeping lists fresh</H2>
      <P>
        A resource&apos;s <Code>refresh</Code> says when its lists and records reload on their own: on focus, on
        reconnect, every so many milliseconds while shown, and how long data stays fresh. A list can change it for
        itself. When a reload in the background finds rows the table didn&apos;t show, the table doesn&apos;t move:
        those rows wait behind a &quot;3 new rows&quot; button, worded by the catalog&apos;s <Code>newRows</Code>, and
        pressing it puts them in. Rows that changed update in place, and the selection and the scroll stay. A reload
        after a change made in this browser shows every row at once.
      </P>
      <Pre code={refreshCode} />

      <H2 id="dialogs">Dialogs</H2>
      <P>
        <Code>useDialogs</Code> gives promise-based <Code>confirm</Code>, <Code>alert</Code> and <Code>prompt</Code>,
        drawn by <Code>NavDialogs</Code> with alert dialog parts in the <Code>DataLayer</Code>&apos;s language.{" "}
        <Code>confirm</Code> resolves true or false (Cancel and Escape are false), <Code>prompt</Code> the text or{" "}
        <Code>null</Code>. One shows at a time and the rest wait in order; one opened over another modal stacks on it. A
        destructive confirm&apos;s button carries <Code>data-agent-confirm</Code>, so an agent shows a person before
        pressing it. It works in any client component, Next.js included.
      </P>
      <Pre code={dialogsCode} />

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
        A page of your own in the navigation is a nav item with a path and your route. To change one screen of a
        resource, <Code>routes</Code> takes a component for <Code>list</Code>, <Code>create</Code>, <Code>detail</Code>{" "}
        or <Code>edit</Code>; <Code>NavScreen</Code>, <Code>nav.routes()</Code>, <Code>resourceRoute</Code> and{" "}
        <Code>navPage</Code> draw it instead.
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

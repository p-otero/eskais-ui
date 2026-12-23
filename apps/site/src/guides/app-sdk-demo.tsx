import { lazy, Suspense } from "react"

import { Skeleton } from "@/components/ui/skeleton"

import { ClientOnly } from "../docs/client-only"
import { A, Article, Code, DocTable, DocTitle, H2, H3, P, Pre, Ul } from "../docs/prose"
import { repositoryUrl } from "../site"

const ShopDemo = lazy(() => import("../demo/app"))
const DemoSource = lazy(() => import("./app-sdk/demo-source"))

const sourceRoot = `${repositoryUrl}/blob/main/apps/site/src/demo`

const files: readonly [file: string, shows: string, guide: string][] = [
  ["schemas.ts", "Zod schemas and as-const enums for orders, customers, products and countries", "/docs/app-sdk"],
  ["services.ts", "memoryService fixtures, and a backend's edit-conflict check", "/docs/app-sdk-data"],
  ["orders.tsx", "the orders resource, its optimistic, bulk and export actions", "/docs/app-sdk-actions"],
  [
    "customers.tsx",
    "customers with relations, Block with undo, and Issue invoice behind a condition on the record",
    "/docs/app-sdk-forms",
  ],
  ["products.ts", "products with a photo upload and an upsert import from CSV or Excel", "/docs/app-sdk-files"],
  ["countries.ts", "a read-only reference resource", "/docs/app-sdk-data"],
  [
    "permissions.ts",
    "four roles, the permissions the backend would send for each, and an approval limit",
    "/docs/app-sdk-permissions",
  ],
  ["shop.ts", "the shop's app: its resources, actions and permission names", "/docs/app-sdk-permissions"],
  ["nav.ts", "the manifest: groups, badges, shortcuts, and the app's own screens", "/docs/app-sdk-permissions"],
  ["jobs.ts", "a background export with progress, Cancel and Download", "/docs/app-sdk-async"],
  ["live.ts", "new orders pushed into the cache", "/docs/app-sdk-async"],
  ["order-aside.tsx", "a lock on the order, a reminder with a cooldown and a delivery poll", "/docs/app-sdk-async"],
  ["order-edit.tsx", "a guarded draft and the colleague whose save makes a conflict", "/docs/app-sdk-forms"],
  ["onboarding.tsx", "the three-step new customer flow with its consent", "/docs/app-sdk-forms"],
  ["uploads.ts", "the photo upload's checks and transport", "/docs/app-sdk-files"],
  ["settings.ts", "the preferences, whose screen comes from the schema", "/docs/app-sdk-session"],
  ["url-state.ts", "the dashboard's filter in the address", "/docs/app-sdk-session"],
  ["dashboard.tsx", "stats and the latest orders with formatted money and times", "/docs/app-sdk-i18n"],
  ["errors.ts", "how failures show", "/docs/app-sdk-actions"],
  ["locale.ts", "strict English and Spanish catalogs over the shipped ones", "/docs/app-sdk-i18n"],
  ["screens.tsx", "the lists with their views, scopes, imports and exports", "/docs/app-sdk-data"],
  ["app.tsx", "the DataLayer, the shell, the idle timeout and the role and language", "/docs/app-sdk"],
]

const agentSteps = `// The refs are the labels the snapshot lists, in the shop's language
await act({ steps: [{ ref: "Pages", action: "navigate", args: ["orders"] }] })
await act({ steps: [{ ref: "Orders list", action: "filter", args: ["status", ["pending"]] }] })
await act({ steps: [{ ref: "orders.markPaid", action: "run", args: [{ target: { id: 7 } }] }] })
// { ok: true }

// As a viewer, the same step fails with the reason the button's tooltip gives a person
await act({ steps: [{ ref: "Signed in as", action: "setValue", args: ["viewer"] }] })
await act({ steps: [{ ref: "orders.markPaid", action: "run", args: [{ target: { id: 7 } }] }] })
// { ok: false, error: { message: "orders.markPaid isn't available: Your role can only look. [unavailable:orders.markPaid]" } }`

export default function AppSdkDemo() {
  return (
    <Article>
      <DocTitle
        eyebrow="App SDK"
        title="Demo app"
        description="The back office of a small furniture shop, built with App SDK and running in your browser on in-memory services. Every screen below comes from a handful of definitions."
      />
      <P>
        Nothing here talks to a server: the services are <Code>memoryService</Code> fixtures, and the jobs, live orders
        and uploads are fakes in this tab that behave like a backend would. Swap them for <Code>restService</Code>, an{" "}
        <Code>EventSource</Code> and a signed URL and the screens stay the same. Paths live in a memory router; the bar
        above the shop shows them.
      </P>
      <ClientOnly wide={806} narrow={806}>
        <Suspense fallback={<Skeleton className="h-201.5 w-full" />}>
          <ShopDemo />
        </Suspense>
      </ClientOnly>

      <H2 id="try">Things to try</H2>
      <H3 id="try-orders">Orders</H3>
      <Ul>
        <li>
          Filter by status, sort by total, then save it as a view; the tabs count the pending orders. Select a few and
          export them: the job runs in the background with progress, and its file downloads from the jobs menu.
        </li>
        <li>
          Mark a pending order as paid: it changes at once, and goes back if the call fails. New orders arrive every 20
          seconds, or press the cart; the list keeps them behind &quot;1 new row&quot; instead of moving.
        </li>
        <li>
          Edit an order, press <em>A colleague saves it</em>, then save yours: the conflict dialog shows both versions.
          Leaving the form with changes asks first, and a reload brings the draft back.
        </li>
        <li>
          Open an order in two tabs: the second finds it taken. Send a payment reminder and watch the cooldown and the
          delivery.
        </li>
      </Ul>
      <H3 id="try-customers">Customers and products</H3>
      <Ul>
        <li>
          New customer is a three-step flow: an email that exists is refused, and the last step asks for the terms.
          Issue invoice stays off, with the reason, for a customer with no tax id.
        </li>
        <li>
          Export products as Excel, change a price or add a row, and import the file back: rows with a known SKU update.
          Edit a product to give it a photo.
        </li>
      </Ul>
      <H3 id="try-app">The app around them</H3>
      <Ul>
        <li>
          Switch the role to Viewer: New, Edit and the write actions leave or turn off with the reason. A manager
          can&apos;t approve an order over €1,500, and only an administrator changes the shop&apos;s settings.
        </li>
        <li>
          Switch to Spanish: every label, message, plural, date and amount follows. The dashboard&apos;s status and
          period stay in the address, so a link reproduces them.
        </li>
        <li>
          Press <Code>?</Code> for the shortcuts, <Code>g o</Code> for orders, <Code>Shift+N</Code> for a checkout, or
          open the palette. Set the sign-out time to one minute in Preferences and stop moving: the warning counts down.
        </li>
      </Ul>

      <H2 id="agents">Agents</H2>
      <P>
        The demo publishes the page&apos;s <Code>snapshot</Code>, <Code>query</Code> and <Code>act</Code> through
        WebMCP, so an agent in the browser runs the shop with the same permissions as the person: a refused step fails
        with the reason, and a destructive one waits for your approval. See <A to="/docs/agents">Agents</A>.
      </P>
      <P>
        <em>Try it with an agent</em>, above the shop, runs a scripted agent through the same tools and shows each call
        with its response: approving an order waits for you in the approval dialog, and a viewer&apos;s{" "}
        <Code>orders.markPaid</Code> fails with the reason the button&apos;s tooltip gives. <em>Reset the demo</em> puts
        the shop back as it loaded.
      </P>
      <Pre code={agentSteps} title="agent.ts" language="ts" />

      <H2 id="source">Source</H2>
      <P>
        The app is split by area, as a real one would be. Each file links to its source on GitHub and to the guide that
        explains it.
      </P>
      <DocTable
        label="The demo's files"
        head={["File", "What it shows", "Guide"]}
        rows={files.map(([file, shows, guide]) => [
          <A key="file" href={`${sourceRoot}/${file}`}>
            <Code>{file}</Code>
          </A>,
          shows,
          <A key="guide" to={guide}>
            {guide.replace("/docs/", "")}
          </A>,
        ])}
      />
      <ClientOnly wide={560} narrow={560}>
        <Suspense fallback={<Skeleton className="h-140 w-full" />}>
          <DemoSource />
        </Suspense>
      </ClientOnly>
    </Article>
  )
}

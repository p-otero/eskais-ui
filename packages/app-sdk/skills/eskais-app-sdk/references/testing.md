# Testing what an agent may do

Every screen an agent can use gets a test that proves what it may and may not do: the steps it should take run, the ones the app forbids are refused with the reason, and a destructive one waits for a person. Run an agent's steps against the app's own bridge (`createAgent()` from `@ui-sdk/react/agent`) and read the outcome as a `Decision`, in Vitest with Testing Library. `@eskais/app-sdk/testing` holds `createAppTest` for headless tests and the browser runner: `createE2E` for journeys on reused tabs and `visualMatrix` for screenshots.

A refusal is data: `decisionOf(result.error)` reads it from a failed step, `decisionOf(error)` from a thrown refusal. It tells a refusal from any other failure (a label that names nothing isn't a refusal: `undefined`), so assert on it rather than on `result.ok` and a message.

| Outcome                    | `decisionOf(result.error)`                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------------- |
| the step ran               | `undefined`, and `result.ok` is `true` (`result.values` says what changed)                      |
| the app refused it         | `{ kind: DecisionKind.denied, code: RefusalKind.refused, reason, rule }`: a `can`, or a 403     |
| the state doesn't offer it | `{ kind: DecisionKind.denied, code: RefusalKind.unavailable, reason, rule }`: a workflow state  |
| it waits for a person      | `{ kind: DecisionKind.needsApproval, requirements }`: a `data-agent-confirm` with no say-so yet |
| the person said no         | `{ kind: DecisionKind.denied, code: RefusalKind.declined, reason }`                             |

Match with `toMatchObject` on the kind, the code, the `rule` (`orders.approve:can` for an action's `can`, `orders:can` for a resource's, `server` for a 403) and a few words of the reason (`expect.stringContaining`), never the whole sentence: it is in the app's language.

## Start here: three tests

A headless test of a screen's data and checks, in Node, with no DOM. It fails on an empty list as well as on a wrong row:

```ts
// src/customers/customers.node.test.ts
import { defineApp, defineResource, defineValues, memoryService } from "@eskais/app-sdk"
import { createAppTest } from "@eskais/app-sdk/testing"
import { expect, test } from "vitest"

import { choice, number, text } from "@/components/ui/fields"

const status = defineValues({ active: "Active", paused: "Paused" })
const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
  service: memoryService({
    rows: [
      { id: 1, name: "Ana", status: "active" },
      { id: 2, name: "Luis", status: "paused" },
    ],
  }),
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true }),
    status: choice(status, { label: "Status", filter: true }),
  },
})
const app = defineApp({ resources: [customers] })

test("the active filter shows active customers and no others", async () => {
  const shop = createAppTest(app, { as: { id: 1 } })
  try {
    const list = shop.list(customers)
    list.setState({ filter: { status: "active" }, page: 1 })
    await shop.settled()

    const statuses = list.getState().rows.map((row) => row.status)
    expect(statuses).toContain("active")
    expect(statuses).not.toContain("paused")
  } finally {
    shop.dispose()
  }
})
```

A browser test of the same screen, on a reused tab that `<AppTestHarness>` resets between flows (see "Tier 2" below for the provider). It closes the tabs whatever happens and asserts what a person sees:

```ts
// e2e/customers.spec.ts
import { createE2E, playwrightTabOpener } from "@eskais/app-sdk/testing"
import { expect, test } from "@playwright/test"
import type { Page } from "playwright"

test("the customers list pages forward", async ({ browser, baseURL }) => {
  const e2e = createE2E<Page>({ openTab: playwrightTabOpener<Page>(browser, { origin: baseURL ?? "", route: "/" }) })
  try {
    await e2e.assertFlows([
      {
        id: "customers-next-page",
        route: "/customers",
        run: async ({ page, harness }) => {
          await page.getByRole("button", { name: "Next page" }).click()
          await harness.settled()
          await expect(page.getByText("Page 2 of 3")).toBeVisible()
        },
      },
    ])
  } finally {
    await e2e.close()
  }
})
```

A refusal test: the action's `can` says no, with the sentence the person reads and what decided:

```ts
// src/orders/approve.node.test.ts
import {
  data,
  DecisionKind,
  defineAction,
  defineApp,
  defineResource,
  memoryService,
  numberField,
  RefusalKind,
} from "@eskais/app-sdk"
import { createAppTest } from "@eskais/app-sdk/testing"
import { expect, test } from "vitest"
import { z } from "zod/mini"

// Spec: the backend sends each row's answer; the rule (who approves a large order) stays on the server.
const capability = z.object({ allowed: z.boolean(), reason: z.optional(z.string()) })
const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService(),
  title: (row) => String(row.id),
  fields: {
    id: numberField(),
    total: data(z.number()),
    can: data(z.optional(z.object({ approve: capability }))),
  },
})
const approveOrder = defineAction(orders, {
  id: "orders.approve",
  can: ({ row }) => row?.can?.approve,
  run: (row) => Promise.resolve(row),
})
const app = defineApp({ resources: [orders], actions: [approveOrder] })

test("the button is off with the backend's reason", () => {
  const desk = createAppTest(app, { as: { id: 2 } })
  try {
    const refused = { allowed: false, reason: "Orders over €1,000 need a manager." }
    const approve = desk.action(approveOrder, { on: { id: 7, total: 4_000, can: { approve: refused } } })
    expect(approve.getState().decision).toMatchObject({
      kind: DecisionKind.denied,
      code: RefusalKind.refused,
      reason: "Orders over €1,000 need a manager.",
      rule: "orders.approve:can",
    })
  } finally {
    desk.dispose()
  }
})
```

The decision is what the screen shows, and a run on that row sends nothing: `can` blocks. The backend's own refusal (a 403 for a row that changed since) is tested against the backend, or with a service that answers it.

An agent's refusals are tested the same way, on the screen: below.

## Vitest and Testing Library

One bridge per test file, and unmount between tests (`afterEach(cleanup)` unless Vitest runs with `globals: true`). The bridge's `allow` is the person: a bridge without one can't press a `data-agent-confirm` control and asks for a person, and one whose `allow` reads `step.confirm` and says no is declined.

```tsx
// src/orders/orders-agent.test.tsx
import { DecisionKind, decisionOf, RefusalKind } from "@eskais/app-sdk"
import { cleanup, render } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, expect, test } from "vitest"

import { Button } from "@/components/ui/button"

const agent = createAgent()
const personSaysNo = createAgent({ allow: (step) => step.confirm === undefined })
afterEach(cleanup)

function Orders({ pending }: { pending: boolean }) {
  return (
    <div>
      <Button disabled={!pending}>Mark paid</Button>
      <Button data-agent-confirm="Deletes order #1042">Delete order</Button>
    </div>
  )
}

test("an agent can see the order's actions and can't delete it alone", async () => {
  render(<Orders pending />)
  const labels = agent.snapshot().map((entry) => entry.label)
  expect(labels).toEqual(expect.arrayContaining(["Mark paid", "Delete order"]))

  const paid = await agent.act({ steps: [{ ref: "Mark paid", action: "press" }] })
  expect(paid.ok).toBe(true)

  const removed = await agent.act({ steps: [{ ref: "Delete order", action: "press" }] })
  expect(decisionOf(removed.error)).toMatchObject({ kind: DecisionKind.needsApproval })
})

test("the person's no stops the delete", async () => {
  render(<Orders pending />)
  const removed = await personSaysNo.act({ steps: [{ ref: "Delete order", action: "press" }] })
  expect(decisionOf(removed.error)).toMatchObject({ kind: DecisionKind.denied, code: RefusalKind.declined })
})
```

For a block's own refusals (`ResourcePage`, `ResourceActionButton`, a workflow's transitions), render the block with its resource and assert the reason your catalog words: `expect(decisionOf((await agent.act({ steps: [{ ref: "Orders", action: "remove", args: ["7"] }] })).error)).toMatchObject({ kind: DecisionKind.denied, reason: expect.stringContaining("can't be deleted") })`.

A page's forms load beside its first render, so wait for one: `await screen.findByRole("form", { name: "New order" })` after rendering `/orders/new`, `await screen.findByRole("dialog")` after pressing New. They're loaded by the time a list's rows are, and from then on they open at once.

## Checklist

1. Read the agent's snapshot and expect every control the screen's task names, so one the agent can't find fails the test.
2. One step that runs per thing an agent should do, in the words a person would use.
3. One refused step per `can` that forbids something (a permission, a workflow state, a read-only resource), matching its code and `rule` and a few words of the reason.
4. One step per `data-agent-confirm` that waits for a person (`DecisionKind.needsApproval`) and one the person declines.

---

## Fast 3-tier E2E architecture

Instead of booting a fresh browser context for every business-logic permutation, split verification into three deterministic tiers using `@eskais/app-sdk`, `@eskais/app-sdk/react` and `@eskais/app-sdk/testing`:

| Tier                                     | What it verifies                                                                                                                                                        | Tools                                                  | Typical speed                            |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------- |
| **Tier 1 — Headless controllers (Node)** | Permissions, filters, pagination, 422 validation, version conflicts, WIP limits, debounce, retries, cache invalidation (against memory services or real route handlers) | `createAppTest`, `defineController`                    | ~0.1–1 ms / state                        |
| **Tier 2 — Real browser journeys**       | Critical user flows, SSR/hydration, cookies/auth, JSX wiring, real hit-testing, toasts, focus/ARIA                                                                      | `<AppTestHarness>`, `playwrightTabOpener`, `createE2E` | ~75–150 ms / flow (frozen transitions)   |
| **Tier 3 — Visual regression matrix**    | Every `screen × appearance` (`dark`, `density`, `radius`, `theme`) with frozen transitions and pixel diffing                                                            | `createE2E`, `visualMatrix`                            | ~15–20 ms / state across 8 parallel tabs |

### Tier 1: pure-Node controller tests (`createAppTest`)

Every `use*` data and action hook wraps a headless controller built on `defineController` (the package's own controllers aren't exported), and a custom screen can define its own with `defineController` + `useController`. `createAppTest(app, { as: user })`, from `@eskais/app-sdk/testing`, wires a `QueryClient`, a `ControllerScope`, `app.as(user)`, the app's audit, the language and the errors into each of them (`test.list`, `test.record`, `test.action`, `test.actionForm`, `test.board`, `test.dashboard`, `test.mutations`, `test.draft`…): test them in Node (`@vitest-environment node`) with no DOM. Polling (`refetchInterval`) runs there as in a browser, so fake timers drive it.

What each call reaches:

| Call                          | What it does                                                                                                                                                                                                                                                      |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test.as(user, { agent })`    | Another actor over the same backend and `scope`, with a cache of its own, so a viewer never reads what an admin loaded. `shareCache: true` shares the first actor's cache instead. `reset`, `settled`, `dispose` and `assertNoLeaks` reach every actor.           |
| `test.settled({ timeoutMs })` | Waits until no controller has tracked work or a request in flight, also work one controller starts in another. Past `timeoutMs` (10 s) it rejects with a `SettledTimeoutError` that names each controller, resource and request still pending (`test.pending()`). |
| `test.reset()`                | Cancels reads in flight, clears every actor's cache, runs `onReset` (reseed the backend there), resets every controller's state (a list's view goes back to its first page and filter, a routed one too), reads again what was on show, and settles.              |
| `test.use(controller)`        | Registers a `defineController` of your own; its `dispose()` takes it out of the scope again.                                                                                                                                                                      |
| `test.dispose()`              | Disposes every controller and clears every cache. Call `assertNoLeaks()` after it: it counts the observers that were still reading before the caches were cleared.                                                                                                |

With `locale`, a refusal reads in that language: `decision.reason` is the sentence a person sees, and `decision.rule` what decided (`<action>:can`, `<resource>:can`, `server`), for a check that survives a change of wording.

```ts
// src/customers/customers-controller.node.test.ts
import {
  ActionFailure,
  defineAction,
  defineApp,
  defineResource,
  defineValues,
  memoryService,
  TextFormat,
} from "@eskais/app-sdk"
import { createAppTest } from "@eskais/app-sdk/testing"
import { expect, test } from "vitest"

import { choice, number, text } from "@/components/ui/fields"

const service = memoryService({
  rows: [
    { id: 1, name: "Ana", status: "active" },
    { id: 2, name: "Luis", status: "paused" },
  ],
})
const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
  service,
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true }),
    status: choice(defineValues({ active: "Active", paused: "Paused" }), { label: "Status", filter: true }),
  },
})
const Permission = { membersInvite: "members.invite" } as const
const inviteMember = defineAction({
  id: "invite-member",
  input: { email: text({ label: "Email", format: TextFormat.email, required: true }) },
  can: ({ has }) => has(Permission.membersInvite),
  run: () => Promise.resolve({ ok: true }),
})
const app = defineApp({ resources: [customers], actions: [inviteMember], permissions: Permission })

test("filters, checks permissions and resets without a browser", async () => {
  const shop = createAppTest(app, { as: { id: 1, permissions: [Permission.membersInvite] } })

  try {
    const list = shop.list(customers)
    const viewerForm = shop.as({ id: 2, permissions: [] }).actionForm(inviteMember)

    list.setState({ filter: { status: "active" }, page: 1, size: 10 })
    await shop.settled()
    expect(list.getState().rows.map((row) => row.name)).toEqual(["Ana"])

    const denied = await viewerForm.submit({ email: "ana@example.com" })
    expect(denied).toMatchObject({ ok: false, reason: ActionFailure.denied })

    await shop.reset()
    expect(list.getState().state.page).toBe(1)
    expect(list.getState().state.filter).toEqual({})
  } finally {
    shop.dispose()
  }
  shop.assertNoLeaks()
})
```

### Tier 2 & Tier 3: reused-tab browser flows and visual matrix (`<AppTestHarness>` + `createE2E`)

Mount `<AppTestHarness>` around or inside the app's `<DataLayer>` (only when `NEXT_PUBLIC_E2E_HARNESS=1` or non-production), passing any app-specific cleanup (such as dismissing open toasts) in `onReset`. It observes every `DataLayer` mounted in the page, wherever it sits, each with its own client: `reset()` cancels and clears their caches, dialogs and controllers and remounts what the harness wraps, and `settled()` waits for their controllers, queries, mutations and finite transitions, until a whole pass sees nothing new. `harness.status()` reports `layers` and `pending`.

```tsx
// src/app/providers.tsx
import { defineApp, memoryRouter } from "@eskais/app-sdk"
import { AppTestHarness, DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import type { ReactNode } from "react"

import { toast } from "@/components/ui/toast"

const client = new QueryClient()
const router = memoryRouter("/")
const app = defineApp()
const user = { id: 1 }

export function Providers({ children }: { children: ReactNode }) {
  return (
    <DataLayer client={client} router={router} app={app} user={user}>
      <AppTestHarness enabled={process.env.NEXT_PUBLIC_E2E_HARNESS === "1"} onReset={() => toast.dismiss()}>
        {children}
      </AppTestHarness>
    </DataLayer>
  )
}
```

Drive both Tier 2 journeys and Tier 3 visual matrices over one shared `playwrightTabOpener` with atomic resets, deterministic `settled()`, CSS transitions frozen by default, filesystem PNG baselines and formatted failure reports (no `waitForTimeout`, no `networkidle`). Each flow gets a tab of its own for as long as it runs, also when `runFlow` and `assertFlows` run at once, and a tab that fails to get ready is closed. A screen with no baseline fails in the default `compare` mode; `visualMode: "update"` writes baselines and `"capture"` only captures, and the report counts what was `compared`, `updated` and `captured`. Every flow asserts something a person sees:

```ts
// e2e/run-suite.ts
import { createE2E, playwrightTabOpener, VisualMode } from "@eskais/app-sdk/testing"
import { expect } from "@playwright/test"
import type { Browser, Page } from "playwright"

export async function runSuite(browser: Browser, origin: string) {
  const e2e = createE2E<Page>({
    openTab: playwrightTabOpener<Page>(browser, {
      origin,
      route: "/customers",
      cookies: [{ name: "session", value: "1", url: origin }],
      deviceScaleFactor: 2,
      disableEventSource: true,
      profiles: {
        mobile: { viewport: { width: 390, height: 844 }, contextOptions: { hasTouch: true, isMobile: true } },
      },
    }),
    lanes: 4,
    visualLanes: 8,
    baselines: "e2e/__snapshots__",
    visualMode: process.env.UPDATE_SNAPSHOTS === "1" ? VisualMode.update : VisualMode.compare,
  })

  try {
    await e2e.assertFlows([
      {
        id: "customers-paging",
        route: "/customers",
        run: async ({ page, harness }) => {
          await page.getByRole("button", { name: /Next/i }).click()
          await harness.settled()
          await expect(page.getByText(/Page 2/)).toBeVisible()
        },
      },
      {
        id: "customers-mobile-drawer",
        profile: "mobile",
        route: "/customers",
        run: async ({ page, harness }) => {
          await page.getByRole("button", { name: /Filters/i }).tap()
          await harness.settleAnimations({ finish: true })
          await expect(page.getByRole("dialog", { name: /Filters/i })).toBeVisible()
        },
      },
    ])

    await e2e.assertVisual({
      screens: [
        { id: "dashboard", route: "/dashboard" },
        { id: "customers", route: "/customers" },
      ],
      appearance: {
        dark: [false, true],
        densities: [null, "compact"],
        radii: ["none", "sm", "md", "lg", "full"],
      },
    })
  } finally {
    await e2e.close()
  }
}
```

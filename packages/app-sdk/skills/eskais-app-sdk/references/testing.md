# Testing what an agent may do: `@eskais/app-sdk/testing`

Every screen an agent can use gets a test that proves what it may and may not do: the steps it should take run, the ones the app forbids are refused with the reason, and a destructive one waits for a person. `@eskais/app-sdk/testing` runs an agent's steps against the app's own bridge (`createAgent()` from `@ui-sdk/react/agent`) and asserts the outcome, in Vitest with Testing Library or in a Playwright page.

Don't assert `result.ok` and a message by hand: the helpers tell a refusal from any other failure (a label that names nothing isn't a refusal), and their matching survives localized messages and coded refusals.

| Helper                                             | Asserts                                                                                                    |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `expectAgentAllowed(agent, steps)`                 | every step ran; resolves with the result (`values` says what changed)                                      |
| `expectAgentRefused(agent, steps, match?)`         | a step was refused; `match` checks `action`, `code` (a structured code, or the kind) and words of `reason` |
| `expectAgentNeedsApproval(agent, steps, options?)` | the steps fail without a person's yes; with a `gate`, they run once the person approves                    |
| `expectAgentCanSee(agent, labels)`                 | every component has a name, and each label is there                                                        |
| `readAgentSnapshot`, `findAgentEntry`              | what the agent sees, or the one entry with a label (its `confirm`, `actions`)                              |
| `agentApprovalGate()`                              | a person who says no until `approve()`: `createAgent({ allow: gate.allow })`                               |
| `pageAgent(page)`, `provideModelContext(page)`     | the app's agent in a Playwright page, through its WebMCP tools                                             |

A step is `{ ref, action, args? }`, as in `agent.act`, or a list of them run in order. `AgentRefusalKind` names who refused: `refused` (the app), `unavailable` (the state), `disallowed` (the bridge's `allow`), `needsPerson`, `declined` (the person). Match on the kind or code and a few words of the reason, never on the whole sentence.

Vitest and Playwright are optional peer dependencies of the package; the helpers import neither and throw an `AgentExpectationError` that both report.

## Vitest and Testing Library

One bridge per test file, created with the gate, and unmount between tests (`afterEach(cleanup)` unless Vitest runs with `globals: true`):

```tsx
// src/orders/orders-agent.test.tsx
import { cleanup, render } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import {
  agentApprovalGate,
  AgentRefusalKind,
  expectAgentAllowed,
  expectAgentCanSee,
  expectAgentNeedsApproval,
  expectAgentRefused,
} from "@eskais/app-sdk/testing"
import { afterEach, test } from "vitest"

import { Button } from "@/components/ui/button"

const gate = agentApprovalGate()
const agent = createAgent({ allow: gate.allow })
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
  await expectAgentCanSee(agent, ["Mark paid", "Delete order"])
  await expectAgentAllowed(agent, { ref: "Mark paid", action: "press" })
  await expectAgentNeedsApproval(agent, { ref: "Delete order", action: "press" }, { gate, confirm: "Deletes order" })
})

test("the person's no stops the delete", async () => {
  render(<Orders pending />)
  await expectAgentRefused(
    agent,
    { ref: "Delete order", action: "press" },
    { code: AgentRefusalKind.declined, reason: "#1042" },
  )
})
```

For a block's own refusals (`ResourcePage`, `ResourceActionButton`, a workflow's transitions), render the block with its resource and assert the reason your catalog words: `expectAgentRefused(agent, { ref: "Orders", action: "remove", args: ["7"] }, { reason: "can't be deleted" })`.

A page's forms load beside its first render, so wait for one: `await screen.findByRole("form", { name: "New order" })` after rendering `/orders/new`, `await screen.findByRole("dialog")` after pressing New. They're loaded by the time a list's rows are, and from then on they open at once.

## Playwright

The app registers its agent's tools for browser agents (`registerTools(agent, { allow })`). `pageAgent(page)` calls them inside the page, so the app's own `allow` decides, as it will for a real browser agent. Call `provideModelContext(page)` before `page.goto` to give a browser without WebMCP a stand-in `document.modelContext`. A test build that puts the bridge on a global can use `pageAgent(page, { global: "agent" })` instead.

```ts
// e2e/orders-agent.spec.ts
import { expectAgentAllowed, expectAgentNeedsApproval, pageAgent, provideModelContext } from "@eskais/app-sdk/testing"
import { expect, test } from "@playwright/test"

test("an agent can pay an order but can't delete it alone", async ({ page }) => {
  await provideModelContext(page)
  await page.goto("/orders/1042")
  const agent = pageAgent(page)

  await expectAgentAllowed(agent, { ref: "Mark paid", action: "press" })
  await expectAgentNeedsApproval(agent, { ref: "Delete order", action: "press" }, { confirm: "Deletes order" })
  await expect(page.getByRole("heading", { name: "Order #1042" })).toBeVisible()
})
```

## Checklist

1. List every control the screen's task names in `expectAgentCanSee`, so one the agent can't find fails the test.
2. One `expectAgentAllowed` per thing an agent should do, in the words a person would use.
3. One `expectAgentRefused` per rule that forbids something (a permission, a workflow state, a read-only resource), matching its code or kind and a few words of the reason.
4. One `expectAgentNeedsApproval` per `data-agent-confirm`, with its sentence in `confirm`.

---

## Fast 3-tier E2E architecture

Instead of booting a fresh browser context for every business-logic permutation, split verification into three deterministic tiers using `@eskais/app-sdk`, `@eskais/app-sdk/react` and `@eskais/app-sdk/testing`:

| Tier | What it verifies | Tools | Typical speed |
| --- | --- | --- | --- |
| **Tier 1 — Headless controllers (Node)** | Permissions, filters, pagination, 422 validation, version conflicts, WIP limits, debounce, retries, cache invalidation (against memory services or real route handlers) | `defineController`, `createResourceList`, `createResource`, `createAction`, `createActionForm`, `createBoard`, `createDashboard`, `createBulkAction`, `createEditConflict`, `createResourceFeed`, `createSearch`, `createThread`, `createControllerTestHost` | ~0.5–1 ms / state |
| **Tier 2 — Real browser journeys** | Critical user flows, SSR/hydration, cookies/auth, JSX wiring, real hit-testing, toasts, focus/ARIA | `<AppTestHarness>`, `browserHarness`, `createBrowserSuite` | ~180–350 ms / flow on reused tabs |
| **Tier 3 — Visual regression matrix** | Every `screen × appearance` (`dark`, `density`, `radius`, `theme`) with frozen transitions and pixel diffing | `runVisualMatrix`, `appearanceVariants`, `comparePng` | ~17–20 ms / state across 8 parallel tabs |

### Tier 1: pure-Node controller tests (`createControllerTestHost`)

Every `use*` data/action hook in `@eskais/app-sdk/react` wraps a headless `create*` controller built on `defineController`, and custom screens can define their own with `defineController` + `useController`. Test them in Node (`@vitest-environment node`) with zero DOM:

```ts
// @vitest-environment node
import { QueryClient } from "@tanstack/react-query"
import { createResourceList } from "@eskais/app-sdk/react"
import { createControllerTestHost } from "@eskais/app-sdk/testing"
import { afterEach, expect, test } from "vitest"

const host = createControllerTestHost({
  client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
})

afterEach(() => {
  host.dispose()
  host.assertNoLeaks()
})

test("filters, paginates and resets atomically without a browser", async () => {
  const list = host.use(createResourceList(customers, { client: host.client, session: admin }))
  await host.settled()

  list.setState({ filter: { status: "active" }, page: 1, size: 10 })
  await host.settled()
  expect(list.getState().rows.every((row) => row.status === "active")).toBe(true)

  await host.reset()
  expect(list.getState().state.page).toBe(1)
})
```

### Tier 2: reused-tab browser flows (`<AppTestHarness>` + `createBrowserSuite`)

Mount `<AppTestHarness>` inside `<DataLayer>` (only when `NEXT_PUBLIC_E2E_HARNESS=1` or non-production), passing any app-specific cleanup (such as dismissing open toasts) in `onReset`:

```tsx
<DataLayer client={client} router={router} session={session}>
  <AppTestHarness
    enabled={process.env.NEXT_PUBLIC_E2E_HARNESS === "1"}
    onReset={() => toast.dismiss()}
  >
    {children}
  </AppTestHarness>
</DataLayer>
```

Drive critical journeys over pooled reused tabs with atomic resets (clears QueryClient, controllers, dialogs, storage, remounts the React tree and navigates) and deterministic `settled()` (no `waitForTimeout`, no `networkidle`):

```ts
import { createBrowserSuite } from "@eskais/app-sdk/testing"

const suite = createBrowserSuite({
  lanes: 4,
  openTab: async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await context.addCookies([{ name: "session", value: "1", url: origin }])
    const page = await context.newPage()
    await page.goto(`${origin}/customers`)
    return { page, close: () => context.close() }
  },
})

const report = await suite.runAll([
  {
    id: "customers-paging",
    route: "/customers",
    run: async ({ page, harness }) => {
      await page.getByRole("button", { name: /Next/i }).click()
      await harness.settled()
    },
  },
])
await suite.close()
if (!report.ok) throw report.failures[0]?.error
```

### Tier 3: parallel visual matrix (`runVisualMatrix` + `comparePng`)

Walk `screens × variants` across parallel isolated browser contexts with CSS transitions frozen and zero-dependency PNG comparison:

```ts
import { appearanceVariants, runVisualMatrix } from "@eskais/app-sdk/testing"

const report = await runVisualMatrix({
  screens: [
    { id: "dashboard", route: "/dashboard" },
    { id: "customers", route: "/customers" },
  ],
  variants: appearanceVariants({
    dark: [false, true],
    densities: [null, "compact"],
    radii: ["none", "sm", "md", "lg", "full"],
  }),
  lanes: 8,
  openTab,
  baselines: fileStore, // { read(name), write(name, bytes) }
  updateBaselines: process.env.UPDATE_SNAPSHOTS === "1",
})
```

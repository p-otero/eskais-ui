# Record history: `audit.history`

App SDK never records history. The backend does: an audit table, a revision log, a third-party service. `audit.history` tells the front where to read one record's revisions, newest first, and the blocks show them:

- a `ResourceTable` whose rows open no page gets "View history" in the row's menu, a dialog with the timeline; `ResourceAction.history` in `rowActions` adds it to any other;
- `ResourceDetail` gets a History tab;
- a `ResourceTable` whose rows open no page gets "View history" in the row's menu, a dialog with the timeline; `ResourceAction.history` in `rowActions` adds it to any other;
- `ResourceHistory` is the timeline on its own, and `useResourceHistory` the feed for your own.

Don't write a history table, a diff, a "changed by" list or an approval log by hand. Map the backend's answer to a `Revision` once, in the source. An entry is a change ("Ana Ruiz changed Status"), an action someone did ("Leo Gil rejected it") or both, and one timeline mixes them.

## A revision

A source answers pages of `Revision<T>`, newest first:

| Field      | What                                                                                   |
| ---------- | -------------------------------------------------------------------------------------- |
| `at`       | when (a `Date`, an ISO string or epoch milliseconds)                                   |
| `actor`    | `{ id, name? }`, who did it; without one it reads "Someone"                            |
| `id`       | the backend's revision id, when it has one                                             |
| `kind`     | `RevisionKind.created`, `updated` or `removed`; inferred when left out                 |
| `action`   | what was done, when it was an action: see "Actions: approvals and the like"            |
| `step`     | the stage it was done in (`finance`)                                                   |
| `message`  | the backend's own words for it, said after the name ("cancelled shipment 7")           |
| `reason`   | what the person wrote: a rejection's comment, why a price changed                      |
| `snapshot` | the whole record after the revision (`null` once removed), compared with the older one |
| `changes`  | or only what changed: `[{ path, before, after }]`, with nested paths (`shipping.city`) |

Send `snapshot` when the backend keeps whole versions, `changes` when it keeps a change log. With snapshots, App SDK compares each one with the next older:

- nested objects by path, arrays of rows (objects with an `id`) row by row, a row added or removed as one change;
- never `id`, `version`, the audit stamps (`updatedAt`, `updatedBy`…) or the source's `ignore`;
- a password, transient or `format: "password"` field shows as changed, never its values, also when a change log sends them.

The oldest snapshot of a page waits for the next page, so every entry shown has its changes.

## Actions: approvals and the like

A backend that logs what was done (`submitted`, `approved`, `rejected`) rather than which fields changed sends an `action`. Give each one its words once, as what follows the person's name:

```json
{
  "resources": {
    "contracts": {
      "did": { "submitted": "sent it for approval", "approved": "approved it", "rejected": "rejected it" },
      "steps": { "manager": "Manager", "finance": "Finance" }
    }
  }
}
```

The timeline reads "Leo Gil rejected it", its step, when, and the comment under it, without opening the entry. In another language write whatever follows the name there: "lo rechazó", "hat es abgelehnt", "l''a rejeté" (an apostrophe is doubled in a message).

- `action` is the key in `did`: the backend's name (`approved`), or the resource's own action, `contracts.approve` or `approve`.
- Without words in `did` an entry uses its `message`; with neither, the action's label or its name: "Approve · Ana Ruiz".
- A backend that writes its own sentences ("cancelled shipment 7") needs only `message`. It shows in the backend's language.
- An entry with no `actor` is by "Someone". When those are the system's, word it for the resource: `resources.contracts.history.someone: "System"`.
- An action may carry `changes` or a `snapshot` too: it then opens to the fields. One with neither doesn't disturb the snapshots around it.
- The resource's `can` decides on the history as a whole (`verb === ResourceAction.history`). A comment shows to everyone who may read it, so the backend leaves out one they shouldn't.

An action that runs through App SDK refreshes the open timeline, since it refreshes its resource.

A record that carries its last decision (`review: { verdict, by, at, reason }`) can say it with the same words, anywhere:

```tsx
// admin/contract-review.tsx
"use client"

import { historyLabelsOf } from "@eskais/app-sdk"
import { historyWords, type RevisionActor } from "@eskais/app-sdk/history"
import { useLabels, useResourceLayer } from "@eskais/app-sdk/react"

import { contracts } from "./contracts"

type Review = { verdict: string; by: RevisionActor; reason?: string }

export function ContractReview({ review }: { review: Review }) {
  const { resource } = useResourceLayer(contracts)
  const labels = useLabels(historyLabelsOf, contracts)
  const words = historyWords(resource, { labels })
  return <p>{words.summary({ action: review.verdict, actor: review.by, reason: review.reason })}</p>
}
```

`summary` is the whole sentence: "Leo Gil rejected it (Finance): the receipt is missing".

## The default shape: `restHistory`

A JSON API that answers this shape needs only the URL:

```json
{
  "items": [
    {
      "id": 42,
      "at": "2026-11-30T10:15:00Z",
      "actor": { "id": "u7", "name": "Ana" },
      "kind": "updated",
      "reason": "Price agreed by phone",
      "changes": [{ "path": "amount", "before": 1200, "after": 1100 }]
    }
  ],
  "total": 9,
  "hasMore": true
}
```

An entry may have `action`, `step` and `message` as well, and `comment` instead of `reason`; an `action` that is a kind (`"created"`, `"updated"`, `"removed"`) reads as the `kind`. `items` may also be `content`, `data` or `revisions`, or the answer a bare array; `total` may be `totalElements`; `actor` may be a bare id. A cursor API answers `nextCursor` and takes `cursor: true`.

```ts
// admin/contracts.ts
import { data, defineResource, defineValues, Loaded, restService, TextFormat, type Row } from "@eskais/app-sdk"
import { restHistory } from "@eskais/app-sdk/history"
import { z } from "zod/mini"

import { choice, lines, money, number, relation, text } from "@/components/ui/fields"

import { customers } from "./resources"

export const contractStatus = defineValues({ draft: "Draft", signed: "Signed", ended: "Ended" })

export const contracts = defineResource("contracts", {
  one: "Contract",
  other: "Contracts",
  service: restService("/api/contracts"),
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Number", required: true }),
    customerId: relation(() => customers, { label: "Customer", show: "name", load: true, required: true }),
    amount: money({ label: "Amount", required: true, min: 0 }),
    status: choice(contractStatus, { label: "Status" }),
    signingCode: text({ label: "Signing code", format: TextFormat.password, transient: true }),
    lines: lines(
      {
        id: number(),
        product: text({ label: "Product", required: true }),
        quantity: number({ label: "Quantity", required: true, integer: true, min: 1 }),
      },
      { label: "Lines", loaded: Loaded.detail, column: false },
    ),
    version: data(z.number()),
    updatedAt: data(z.iso.datetime()),
    updatedBy: data(z.string()),
  },
  audit: {
    updatedAt: "updatedAt",
    updatedBy: "updatedBy",
    history: restHistory({ url: (id) => `/api/contracts/${String(id)}/history` }),
  },
})
export type Contract = Row<typeof contracts>
```

`restHistory` sends `GET url(id)?page=1&size=20` (`pageBase: 0` for pages from 0, `params` for other names) with the session's token as `Authorization: Bearer …`. Pass `backend` to read through the app's backend client instead (its base URL, cookies and error reading), and `headers` for more. A failed answer rejects with the same `ServiceError` a list's does.

## A revision log: `map`

A backend that numbers each commit and keeps the entity as it was after it answers something like `{ content: [{ revision: { number, timestamp, author }, operation, entity }], totalElements }`, pages from 0. `map` turns one item into a `Revision`; parse it rather than cast it, and return `undefined` to drop one that doesn't read. `rowOf` is in `references/async-and-live.md`.

```ts
// admin/contract-revisions.ts
import { restHistory, RevisionKind, type Revision } from "@eskais/app-sdk/history"
import { z } from "zod"

import { contracts, type Contract } from "./contracts"
import { rowOf } from "./row-of"

const Operation = { insert: "insert", update: "update", delete: "delete" } as const

const revisionItem = z.object({
  revision: z.object({
    number: z.number(),
    timestamp: z.number(),
    author: z.object({ id: z.string(), displayName: z.string().optional() }).nullable(),
  }),
  operation: z.enum(Operation),
  entity: z.unknown(),
})

const kinds = {
  [Operation.insert]: RevisionKind.created,
  [Operation.update]: RevisionKind.updated,
  [Operation.delete]: RevisionKind.removed,
}

function revisionOf(raw: unknown): Revision<Contract> | undefined {
  const parsed = revisionItem.safeParse(raw)
  if (!parsed.success) return undefined
  const { revision, operation, entity } = parsed.data
  return {
    id: revision.number,
    at: revision.timestamp,
    kind: kinds[operation],
    snapshot: operation === Operation.delete ? null : (rowOf(contracts, entity) ?? null),
    ...(revision.author === null
      ? {}
      : {
          actor: {
            id: revision.author.id,
            ...(revision.author.displayName === undefined ? {} : { name: revision.author.displayName }),
          },
        }),
  }
}

export const contractRevisions = restHistory<Contract, number>({
  url: (id) => `/api/contracts/${String(id)}/revisions`,
  pageBase: 0,
  map: revisionOf,
  ignore: ["lastSyncedAt"],
})
```

Then `audit: { history: contractRevisions }` on the resource. A revision with an `entity` of `null` after a delete reads as Removed; a first one with no older revision, as Created.

## A change-log table: `read`

An audit table with one row per changed column (`{ txId, changedAt, userId, userName, column, oldValue, newValue }`) groups into one revision per transaction. `read` gets the whole answer, so it can group the rows and hand back revisions of the default shape; page the endpoint by transaction (a cursor after the last one) so a page never splits one.

```ts
// admin/contract-change-log.ts
import { restHistory } from "@eskais/app-sdk/history"
import { type Page } from "@eskais/app-sdk"
import { z } from "zod"

import type { Contract } from "./contracts"

const changeRow = z.object({
  txId: z.string(),
  changedAt: z.iso.datetime(),
  userId: z.string(),
  userName: z.string().nullable(),
  column: z.string(),
  oldValue: z.unknown(),
  newValue: z.unknown(),
})
type ChangeRow = z.infer<typeof changeRow>

const changeLog = z.object({ rows: z.array(changeRow), nextCursor: z.string().nullable() })

const paths: Readonly<Record<string, string>> = { total_amount: "amount", customer_id: "customerId" }

function revisionOf(rows: readonly ChangeRow[]) {
  const first = rows[0]!
  return {
    id: first.txId,
    at: first.changedAt,
    actor: { id: first.userId, ...(first.userName === null ? {} : { name: first.userName }) },
    changes: rows.map((row) => ({ path: paths[row.column] ?? row.column, before: row.oldValue, after: row.newValue })),
  }
}

function readChangeLog(raw: unknown): Page<unknown> {
  const parsed = changeLog.safeParse(raw)
  if (!parsed.success) return { items: [] }
  const transactions = Map.groupBy(parsed.data.rows, (row) => row.txId)
  return { items: [...transactions.values()].map(revisionOf), nextCursor: parsed.data.nextCursor }
}

export const contractChangeLog = restHistory<Contract, number>({
  url: (id) => `/api/change-log?entity=contracts&recordId=${String(id)}`,
  cursor: true,
  read: readChangeLog,
})
```

`restHistory` adds `&size=` and `&cursor=` to a URL that already has a query. Without a kind, a change set reads as Updated; send `kind` when the table knows inserts and deletes.

## Any other backend: a plain source

A source is any `{ list(id, query, context) }` that answers a `Page<Revision<T>>`. `query` is `{ size, position }`: `position` is `{ page }` from 1, or with `cursor: true` on the source `{ cursor, direction }`. Pass `context.signal` on, so a closed dialog stops the read.

```ts
// admin/contract-history-source.ts
import { type HistorySource } from "@eskais/app-sdk/history"

import type { Contract } from "./contracts"

type AuditClient = {
  revisions(
    table: string,
    recordId: number,
    options: { offset: number; limit: number; signal: AbortSignal },
  ): Promise<{ rows: { at: string; by: string; before: Contract | null; after: Contract | null }[]; count: number }>
}

export function contractHistory(client: AuditClient): HistorySource<Contract, number> {
  return {
    async list(id, query, context) {
      const page = "page" in query.position ? query.position.page : 1
      const answer = await client.revisions("contracts", id, {
        offset: (page - 1) * query.size,
        limit: query.size,
        signal: context.signal,
      })
      return {
        items: answer.rows.map((row) => ({ at: row.at, actor: { id: row.by }, snapshot: row.after })),
        total: answer.count,
      }
    },
  }
}
```

## Who may read it

History is a verb like any other, `ResourceAction.history`, a verb of the resource's `can`, with the record as `row`: `can: { history: ({ has }) => has(Permission.ordersAudit) }`. A refused session doesn't see the row action or the tab; `ResourceHistory` shows the reason, and `useResourceHistory` reads nothing and answers `allowed: false`. A resource without `audit.history` refuses it with "this resource keeps no history", in the app's language.

Why it doesn't fall back to reading: a revision holds the values a field had, including fields a person has since lost and fields the backend strips from its reads but not from its audit log. The front can't see the second kind, and turning history on for everyone who reads would widen what an existing app shows on upgrade. So it stays off until `audit.history` turns it on for the resource. When only some people should see who changed what, refuse it to the others in the resource's `can`, as above, from a permission the backend sends. Either way, the timeline hides the values of every field and column whose `can` answers `false` for the person: the change shows as "changed (hidden)", like a password, both from snapshots and from a change log. `useResourceHistory` does the same for your own feed. The backend's history endpoint still has to answer only what the caller may read.

## The blocks

`ResourcePage`, `ResourceTable` and `ResourceDetail` add the tab, or the row action where rows open no page, on their own. `history={false}` on `ResourcePage`, `ResourceTable`, `ResourceRowActions` or `ResourceDetail` leaves them out.

The tab has its own path, `resource.paths.tab(id, ResourceTab.history)` (`/contracts/7/history`), like the `hasMany` and `detail.tabs` tabs: choosing it goes there through the router, so reload, back and links open it, and `resource.match` reads it as the record page with `tab: "history"`. A `hasMany` relation or a tab of your own named `history` keeps the path, and the built-in tab is left out. A session refused the history that opens the path gets the record's first tab.

The timeline's code loads when the row action or the tab opens, so the table and the record page don't carry it. The record page still renders on the server on the history path, with the tab selected; the timeline reads its revisions in the browser. Anywhere else, the timeline takes the record's id and, for a per-record check, its row:

```tsx
// admin/contract-aside.tsx
"use client"

import { ResourceHistory } from "@/components/ui/resource-history"

import { contracts, type Contract } from "./contracts"

export function ContractAside({ contract }: { contract: Contract }) {
  return <ResourceHistory resource={contracts} id={contract.id} row={contract} size={10} />
}
```

It words every entry in the app's language: field labels, `defineValues` and options, dates and numbers, a related record's title when it's in the cache, rows as "Lines #7". An agent sees the entries as items, each with its whole sentence (the step and the comment too), and calls `show` (expands one) and `loadMore`.

## Your own feed: `useResourceHistory`

```tsx
// admin/last-change.tsx
"use client"

import { DecisionKind, historyLabelsOf } from "@eskais/app-sdk"
import { historyWords } from "@eskais/app-sdk/history"
import { useFormat, useLabels, useResourceLayer } from "@eskais/app-sdk/react"
import { useResourceHistory } from "@eskais/app-sdk/history/react"

import { contracts } from "./contracts"

export function LastChange({ id }: { id: number }) {
  const { resource, session } = useResourceLayer(contracts)
  const labels = useLabels(historyLabelsOf, contracts)
  const fmt = useFormat()
  const history = useResourceHistory(contracts, id, { size: 1 })
  const latest = history.entries[0]
  if (history.decision.kind !== DecisionKind.allowed || latest === undefined) return null
  const words = historyWords(resource, { labels, format: fmt, session })
  return (
    <p className="text-caption text-muted-foreground">
      {words.actor(latest)}: {latest.changes.map((change) => words.change(change)).join(", ")}
    </p>
  )
}
```

`entries` are `HistoryEntry`s (`at` as a `Date`, `kind`, `actor`, `action`, `step`, `message`, `changes`, `reason`); `allowed` is the check's answer, `hasMore` and `loadMore()` page older ones, and `refetch()` reads again. `historyWords` gives `entry` ("Ana Ruiz changed Status and Total"), `summary` (with the step and the comment), `action`, `step`, `field`, `value`, `change`, `kind` and `actor` in the resource's language: enough for a table with its own columns. Give it the `session`: without one, a related record whose name has a `can` reads "Hidden". `diffSnapshots` works without React.

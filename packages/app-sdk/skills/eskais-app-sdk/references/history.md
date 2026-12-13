# Record history: `audit.history`

App SDK never records history. The backend does: an audit table, a revision log, a third-party service. `audit.history` tells the front where to read one record's revisions, newest first, and the blocks show them:

- `ResourceTable` rows get "View history", a dialog with the timeline;
- `ResourceDetail` gets a History tab;
- `ResourceHistory` is the timeline on its own, and `useResourceHistory` the feed for your own.

Don't write a history table, a diff or a "changed by" list by hand. Map the backend's answer to a `Revision` once, in the source.

## A revision

A source answers pages of `Revision<T>`, newest first:

| Field      | What                                                                                   |
| ---------- | -------------------------------------------------------------------------------------- |
| `at`       | when (a `Date`, an ISO string or epoch milliseconds)                                   |
| `actor`    | `{ id, name? }`, who did it; without one it reads "Someone"                            |
| `id`       | the backend's revision id, when it has one                                             |
| `kind`     | `RevisionKind.created`, `updated` or `removed`; inferred when left out                 |
| `reason`   | a note the person gave                                                                 |
| `snapshot` | the whole record after the revision (`null` once removed), compared with the older one |
| `changes`  | or only what changed: `[{ path, before, after }]`, with nested paths (`shipping.city`) |

Send `snapshot` when the backend keeps whole versions, `changes` when it keeps a change log. With snapshots, App SDK compares each one with the next older:

- nested objects by path, arrays of rows (objects with an `id`) row by row, a row added or removed as one change;
- never `id`, `version`, the audit stamps (`updatedAt`, `updatedBy`…) or the source's `ignore`;
- a password, transient or `format: "password"` field shows as changed, never its values, also when a change log sends them.

The oldest snapshot of a page waits for the next page, so every entry shown has its changes.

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

`items` may also be `content`, `data` or `revisions`, or the answer a bare array; `total` may be `totalElements`; `actor` may be a bare id. A cursor API answers `nextCursor` and takes `cursor: true`.

```ts
// admin/contracts.ts
import { defineResource, FieldKind, restHistory, restService } from "@eskais/app-sdk"
import { z } from "zod"

export const ContractStatus = { draft: "draft", signed: "signed", ended: "ended" } as const

export const contractLine = z.object({ id: z.number(), product: z.string(), quantity: z.number().int().min(1) })

export const contract = z.object({
  id: z.number(),
  number: z.string(),
  customerId: z.number(),
  amount: z.number().min(0),
  status: z.enum(ContractStatus),
  signingCode: z.string().optional(),
  lines: z.array(contractLine),
  version: z.number(),
  updatedAt: z.iso.datetime(),
  updatedBy: z.string(),
})
export type Contract = z.infer<typeof contract>

export const contracts = defineResource<Contract>()({
  key: "contracts",
  schema: contract,
  service: restService<Contract, number>("/api/contracts"),
  title: (row) => row.number,
  fields: [{ key: "number" }, { key: "amount" }, { key: "status" }, { key: "signingCode", as: FieldKind.password }],
  audit: {
    updatedAt: "updatedAt",
    updatedBy: "updatedBy",
    history: restHistory<Contract, number>({ url: (id) => `/api/contracts/${String(id)}/history` }),
  },
})
```

`restHistory` sends `GET url(id)?page=1&size=20` (`pageBase: 0` for pages from 0, `params` for other names) with the session's token as `Authorization: Bearer …`. Pass `backend` to read through the app's backend client instead (its base URL, cookies and error reading), and `headers` for more. A failed answer rejects with the same `ServiceError` a list's does.

## A revision log: `map`

A backend that numbers each commit and keeps the entity as it was after it answers something like `{ content: [{ revision: { number, timestamp, author }, operation, entity }], totalElements }`, pages from 0. `map` turns one item into a `Revision`; parse it rather than cast it, and return `undefined` to drop one that doesn't read.

```ts
// admin/contract-revisions.ts
import { restHistory, RevisionKind, type Revision } from "@eskais/app-sdk"
import { z } from "zod"

import { contract, type Contract } from "./contracts"

const Operation = { insert: "insert", update: "update", delete: "delete" } as const

const revisionItem = z.object({
  revision: z.object({
    number: z.number(),
    timestamp: z.number(),
    author: z.object({ id: z.string(), displayName: z.string().optional() }).nullable(),
  }),
  operation: z.enum(Operation),
  entity: contract.nullable(),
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
    snapshot: operation === Operation.delete ? null : entity,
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
import { restHistory, type Page } from "@eskais/app-sdk"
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
import { isPagePosition, type HistorySource } from "@eskais/app-sdk"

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
      const page = isPagePosition(query.position) ? query.position.page : 1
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

History is a use like any other, `ResourceAction.history`. With `definePermissions` it's refused until `uses` maps it, and a resource's `can` may refuse it per record. A refused session doesn't see the row action or the tab; `ResourceHistory` shows the reason, and `readHistory` rejects with `AppActionRefusedError` without reading. A resource without `audit.history` refuses it with "this resource keeps no history", in the app's language.

Why it doesn't fall back to reading: a revision holds the values a field had, including fields a role has since lost and fields the backend strips from its reads but not from its audit log. The front can't see the second kind, and turning history on for every role that reads would widen what an existing app shows on upgrade. So opting in is one line in `uses`: `[ResourceAction.history]: Op.read`. Map it to its own operation (`Op.audit`) when only some roles should see who changed what. Either way, the timeline hides the values of every field and column whose `requires` the session lacks: the change shows as "changed (hidden)", like a password, both from snapshots and from a change log. `historyEntries(resource, revisions, { complete, session })` does the same for your own feed. The backend's history endpoint still has to answer only what the caller may read.

## The blocks

`ResourcePage`, `ResourceTable` and `ResourceDetail` add the row action and the tab on their own. `history={false}` on `ResourcePage`, `ResourceTable`, `ResourceRowActions` or `ResourceDetail` leaves them out.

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

It words every entry in the app's language: field labels, `defineValues` and options, dates and numbers, a related record's title when it's in the cache, rows as "Lines #7". An agent sees the entries as items and calls `show` (expands one) and `loadMore`.

## Your own feed: `useResourceHistory`

```tsx
// admin/last-change.tsx
"use client"

import { historyWords } from "@eskais/app-sdk"
import { useFormat, useResourceHistory, useResourceLayer } from "@eskais/app-sdk/react"

import { contracts } from "./contracts"

export function LastChange({ id }: { id: number }) {
  const { labels, resource } = useResourceLayer(contracts)
  const fmt = useFormat()
  const history = useResourceHistory(contracts, id, { size: 1 })
  const latest = history.entries[0]
  if (history.allowed !== true || latest === undefined) return null
  const words = historyWords(resource, { labels, format: fmt })
  return (
    <p className="text-caption text-muted-foreground">
      {words.actor(latest)}: {latest.changes.map((change) => words.change(change)).join(", ")}
    </p>
  )
}
```

`entries` are `HistoryEntry`s (`at` as a `Date`, `kind`, `actor`, `changes`, `reason`); `allowed` is the check's answer, `hasMore` and `loadMore()` page older ones, and `refetch()` reads again. `historyWords` gives `entry` ("Ana Ruiz changed Status and Total"), `field`, `value`, `change`, `kind` and `actor` in the resource's language; `historyEntries` and `diffSnapshots` work without React.

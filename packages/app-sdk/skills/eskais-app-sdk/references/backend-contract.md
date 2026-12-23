# The backend's contract

Any backend serves App SDK: what it has to answer is an OpenAPI 3.1 document, written from the app's own definitions. Hand it to whoever writes the backend, generate a server stub or a mock from it, or diff it in CI. There is nothing to install on the server.

```bash
npx app-sdk openapi --out openapi.json
```

It finds and loads `defineApp(…)` as `app-sdk check` does (`app.ts`, `lib/app.ts` or `admin/app.ts`, also under `src/`, or `--app <module>`), offline. Without `--out` it prints the document. The module loads as your bundler reads it: TypeScript, JSX, JSON catalogs, extensionless imports and the `paths` of `tsconfig.json`.

| Flag                   | Does                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| `--with views`         | adds an endpoint the app's `endpoints` doesn't name: several with commas, `all`, or `name=/path` |
| `--server <url>`       | the document's servers, once each                                                                |
| `--title`, `--version` | `info`; the app's `id` and the project's version by default                                      |
| `--export <name>`      | the app's export, when the module has more than one                                              |

## What it describes

Each resource is described as its own service calls it, so `paths`, `params`, a query codec, `updateMethod`, versions and the tenant in the document are the ones the client sends. A resource on `memoryService` gets the defaults (`/api/<key>`), which is how to design a backend before it exists.

| Part           | In the document                                                                                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A list         | its filters, search, sort and pages (or cursor) by their names; `include`; `export` and `columns`; `aggregate` when the service asks for it; its `summary`, when the resource declares one |
| A record       | `GET`, `POST`, `PATCH` (or `PUT`) and `DELETE`, with the bodies of `createSchema` and `updateSchema`                                                                                       |
| Versions       | `ETag` and `If-Match` with a 412, or the version field in the body with a 409; both carry the current record                                                                               |
| Many at once   | `ids` for a batch, `POST …/restore`, `DELETE` by filter, and the count's path, for a service that has them                                                                                 |
| The tenant     | the header, path segment or query parameter `defineTenant`'s `send` says; none on `shared` resources                                                                                       |
| Errors         | RFC 9457 problems with `errors` by field, `code`, `reason` and `retryAfter`; also the plain REST or Spring body the service reads                                                          |
| Actions        | each action's and transition's `request` at its own path and method, with its body and answer                                                                                              |
| Other actions  | `POST /api/actions/<id>` with `{ target, input }`, for those without a `request`, when the backend runs them                                                                               |
| Permissions    | `GET /me` answering `Me { permissions }`, when the app declares `permissions`; a row's optional `can` by action key, on a resource with actions                                            |
| Pending, audit | the 202 `Pending { reason }` of every write, for a call that waits for a person, and `restAuditSink`'s log                                                                                 |
| Other stores   | `restViews`, `restNotifications` with its stream, `backendSession`, the tenants, and each `restHistory` and `restThread`                                                                   |

## Choosing the endpoints

Actions and tenants are on when the app has them, and `GET /me` when it declares `permissions`. Name the rest where you define the app, at the default path (`true`) or the one you gave the store, so the document and the client agree:

```ts
// src/admin/app.ts
import { defineApp } from "@eskais/app-sdk"

import type { User } from "./account"
import { locales } from "./locales"
import { Permission } from "./permissions"
import { resources } from "./resources"

export const app = defineApp({
  resources,
  permissions: Permission,
  me: async (): Promise<User> => (await fetch("/v1/me")).json(),
  locales,
  endpoints: { session: true, views: true, me: "/v1/me", notifications: true },
})
```

`threads` takes the app's `defineThread`s the same way. `--out` says which endpoints it left out.

## Permissions: `GET /me` and a row's `can`

The app decides nothing about who may: it reads two answers of the backend, and the backend checks again on every call.

`GET /api/me` answers the person and their permissions:

```json
{ "id": "ana", "name": "Ana Ruiz", "permissions": ["orders.export", "orders.refund"] }
```

A row may say, by action, what the backend decided for this person:

```json
{ "id": 7, "total": 1200, "can": { "refund": { "allowed": false, "reason": "Refunds over 1,000 € go to finance." } } }
```

- `permissions` is a list of names. `defineApp({ permissions: Permission, me: () => api.me() })` reads it, and `can: ({ has }) => has(Permission.ordersRefund)` asks it. A name the app doesn't declare is ignored, and asking for one warns in development.
- A row's `can` is `Record<actionKey, { allowed: boolean, reason?: string }>`, the key being the action's id past `<resource>.`. `can: ({ row }) => row?.can?.refund` returns it as it is, and the control shows the `reason` while it's off; a row without it is allowed, and the backend decides on the call. What it refuses is never sent. Send it when the answer depends on the record (its state, its owner, an amount) and only the backend knows the rule. Give the row's schema the field, optional as the contract has it, `can: z.object({ refund: capability }).optional()` with `const capability = z.object({ allowed: z.boolean(), reason: z.string().optional() })`, so `row?.can?.refund` is typed.
- `app-sdk openapi` writes both: the `me` endpoint with its `Me` schema, and `can` as an optional property of the row schema of each resource with actions.
- A write the backend takes but doesn't do yet answers `202` with `{ reason }`; the app's run resolves `pending` with that reason (`references/actions-and-errors.md`).

## From code

`openApiDocument` is the same, as a pure function: the same definitions always give the same document, so a test can hold it.

```ts
// src/admin/contract.test.ts
import { openApiDocument } from "@eskais/app-sdk/openapi"
import { expect, test } from "vitest"

import { app } from "./app"

test("the backend's contract", async () => {
  const document = openApiDocument(app, { info: { title: "Back office", version: "1.0.0" } })
  await expect(`${JSON.stringify(document, null, 2)}\n`).toMatchFileSnapshot("./openapi.json")
})
```

It needs no server entry, and `@eskais/app-sdk/openapi` stays out of the app's bundle unless a screen imports it.

## What the backend still decides

- It checks permissions and the tenant's membership on every call. `GET /me` and a row's `can` shape the screen; they don't protect data. Answer a refusal with a 403 problem whose `detail` says why, in the request's language: the app shows it as the reason.
- It keeps who approves what. A call that waits for a person answers 202 with `{ reason }` and changes nothing yet; the backend runs it once it's approved.
- It keeps the audit log.
- `Idempotency-Key` is the same on every retry of one submit: run it once, and answer the same.
- A schema that isn't Zod, Valibot, ArkType or Effect, and has no Standard JSON Schema, is described by the properties App SDK can read, or as an open object.

## Check that the backend keeps it

`app-sdk contract` runs the contract against the backend, in its CI. It's how a check that drifted between the app and the backend shows up:

- every answer keeps the OpenAPI document (`openApiDocument(app)`, or `document`): a success the operation doesn't declare, or a body its schema refuses, fails the case that asked;
- every resource's rows read as its schema, a create the schema refuses answers 422 by field, a stale version 409 or 412, a read with its ETag 304;
- a create whose resource takes an idempotency key (`idempotency: { create: Idempotency.key }`), sent twice with one key, answers the same record and writes once (give a valid one in `creates`);
- for each actor, the list, a create and each sampled row's update answer as the app decides for them: a 403 with a sentence where it refuses, none where it allows. The app decides as `app.as(user)` with the actor's `permissions`, through the resource's `can`, and a row's own `can` (the 403 carries the row's reason). A remove is never sent, allowed or refused (a backend that let a refused one through would delete a real row: test removes against a fixture), an update is empty, and a create is sent only when the schema refuses an empty one, so the contract writes nothing but the idempotent create;

Each case checks its own answers against the document, so a runner that runs them at once reports each problem in the case that asked.

A Spring service is read as Spring pages.

```bash
npx app-sdk contract --url http://localhost:3000 --actors backend/actors.ts
```

`--actors` names a module whose default export gives each actor's `headers` and the app's `user` as `GET /me` answers for them (or a `session`, `createSession({ user, permissions })`); `--actor clerk="authorization:Bearer clerk-token"` adds a header by hand. `--handlers <module>` calls the module's fetch handler in process instead of a server. From a test, `backendContract(app, { fetch, actors, creates })` from `@eskais/app-sdk/testing` gives the same cases, each with a `name` and a `run()` that throws why it doesn't hold:

```ts
// backend/contract.test.ts
import { defineApp, defineResource, restService } from "@eskais/app-sdk"
import { backendContract } from "@eskais/app-sdk/testing"
import { test } from "vitest"

import { number } from "@/components/ui/fields"

const Permission = { ordersRead: "orders.read", ordersWrite: "orders.write" } as const
const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: restService("/api/orders"),
  title: (row) => String(row.id),
  fields: { id: number(), units: number({ label: "Units", required: true }) },
  can: {
    list: ({ has }) => has(Permission.ordersRead),
    get: ({ has }) => has(Permission.ordersRead),
    create: ({ has }) => has(Permission.ordersWrite),
    update: ({ has }) => has(Permission.ordersWrite),
    remove: ({ has }) => has(Permission.ordersWrite),
  },
})
const app = defineApp({ resources: [orders], permissions: Permission })
const server = (request: Request) => fetch(new URL(new URL(request.url).pathname, "http://localhost:3000"), request)
const actors = {
  clerk: { headers: { authorization: "Bearer clerk" }, user: { id: 1, permissions: ["orders.read"] } },
  manager: {
    headers: { authorization: "Bearer manager" },
    user: { id: 2, permissions: ["orders.read", "orders.write"] },
  },
}

for (const each of backendContract(app, { fetch: server, actors })) test(each.name, () => each.run())
```

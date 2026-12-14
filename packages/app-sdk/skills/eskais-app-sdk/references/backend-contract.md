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

| Part             | In the document                                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A list           | its filters, search, sort and pages (or cursor) by their names; `include`; `export` and `columns`; `aggregate` when the service asks for it; its `summary`, when the resource declares one |
| A record         | `GET`, `POST`, `PATCH` (or `PUT`) and `DELETE`, with the bodies of `createSchema` and `updateSchema`                                                                                       |
| Versions         | `ETag` and `If-Match` with a 412, or the version field in the body with a 409; both carry the current record                                                                               |
| Many at once     | `ids` for a batch, `POST …/restore`, `DELETE` by filter, and the count's path, for a service that has them                                                                                 |
| The tenant       | the header, path segment or query parameter `defineTenant`'s `send` says; none on `shared` resources                                                                                       |
| Errors           | RFC 9457 problems with `errors` by field, `code`, `reason` and `retryAfter`; also the plain REST or Spring body the service reads                                                          |
| Actions          | each action's and transition's `request` at its own path and method, with its body and answer                                                                                              |
| Other actions    | `POST /api/actions/<id>` with `{ target, input, preview }`, for those without a `request`, when the backend runs them                                                                      |
| Approvals, audit | `restApprovals`' inbox and decisions, the 202 of a call that waits for a person, and `restAuditSink`'s log                                                                                 |
| Other stores     | `restViews`, `restNotifications` with its stream, `backendSession`, the tenants, and each `restHistory` and `restThread`                                                                   |

## Choosing the endpoints

Actions and tenants are on when the app has them. Name the rest where you define the app, at the default path (`true`) or the one you gave the store, so the document and the client agree:

```ts
// src/admin/app.ts
import { defineApp } from "@eskais/app-sdk"

import { appLocales } from "./locales"
import { nav } from "./nav"
import { permissions } from "./permissions"
import { resources } from "./resources"

export const app = defineApp({
  resources,
  nav,
  permissions,
  i18n: appLocales,
  endpoints: { session: true, views: true, approvals: "/v1/approvals", notifications: true },
})
```

`threads` takes the app's `defineThread`s the same way. `--out` says which endpoints it left out.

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

- It checks permissions, the tenant's membership and who may decide an approval. The client's checks word refusals; they don't protect data. Answer a refusal with a 403 problem whose `detail` says why, in the request's language.
- It keeps the audit log's and the approvals' entries, and runs an approved call once.
- `Idempotency-Key` is the same on every retry of one submit: run it once, and answer the same.
- A schema that isn't Zod, Valibot, ArkType or Effect, and has no Standard JSON Schema, is described by the properties App SDK can read, or as an open object.

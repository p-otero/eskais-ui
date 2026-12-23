/**
 * Perf: what an app ships when it imports one primitive and uses it, measured by `tooling/perf/app-sdk-entries.mjs`
 * against the budgets in `tooling/perf/budgets.json`, and checked by `entry-weight.test.ts` to word no more of the
 * catalog than it shows.
 */
export const primitiveEntries = {
  createSession: `
    import { createSession } from "@eskais/app-sdk"
    export const session = createSession({ user: { id: "u1" }, permissions: ["orders.read"] })
  `,
  defineAction: `
    import { defineAction } from "@eskais/app-sdk"
    export const archive = defineAction({ id: "orders.archive", label: "Archive", run: () => Promise.resolve() })
  `,
  "defineResource+readOnlyService": `
    import { defineResource, PagePositionKind, readOnlyService, textField } from "@eskais/app-sdk"
    export const repos = defineResource("repos", {
      one: "Repository",
      other: "Repositories",
      title: (row) => row.id,
      fields: { id: textField({ readOnly: true }) },
      service: readOnlyService({
        capabilities: { position: PagePositionKind.page },
        list: () => Promise.resolve({ items: [], total: 0 }),
        get: (id) => Promise.resolve({ id }),
      }),
    })
  `,
  "a plain resource+one action": `
    import { defineAction, defineResource, numberField, restService, textField } from "@eskais/app-sdk"
    type Invoice = { id: number; customer: string; amount: number }
    export const invoices = defineResource("invoices", {
      one: "Invoice",
      other: "Invoices",
      service: restService<Invoice, number>("/api/invoices"),
      title: (row) => row.customer,
      fields: {
        id: numberField({ readOnly: true }),
        customer: textField({ required: true }),
        amount: numberField({ required: true }),
      },
    })
    export const archive = defineAction(invoices, { id: "invoices.archive", request: { path: "{id}/archive" } })
  `,
  "createSession+defineAction check": `
    import { createSession, defineAction } from "@eskais/app-sdk"
    export const session = createSession({ user: { id: "u1" }, permissions: ["orders.read", "orders.refund"] })
    export const refund = defineAction({
      id: "orders.refund",
      label: "Refund",
      can: ({ has }) => has("orders.refund") || { allowed: false, reason: "Ask a manager" },
      run: () => Promise.resolve(),
    })
    export const canRefund = () => refund.check({ kind: "none" }, { session })
  `,
  "stage 0: defineApp+run": `
    import { defineAction, defineApp } from "@eskais/app-sdk"
    export const archive = defineAction({ id: "orders.archive", label: "Archive", run: () => Promise.resolve() })
    export const app = defineApp({ actions: [archive] })
    export const archived = () => app.as(null).run(archive)
  `,
  "createSession+defineAction with an input": `
    import { createSession, defineAction, numberField, textField } from "@eskais/app-sdk"
    export const session = createSession({ user: { id: "u1" }, permissions: ["orders.refund"] })
    export const refund = defineAction({
      id: "orders.refund",
      label: "Refund",
      input: { amount: numberField({ required: true, max: 5000 }), note: textField({ maxLength: 200 }) },
      can: ({ has }) => has("orders.refund"),
      run: () => Promise.resolve(),
    })
  `,
}

/**
 * Perf: what an app ships when it imports one feature entry's `define…`, measured the same way. Unlike a primitive,
 * a feature entry may bring the whole catalog.
 */
export const subpathEntries = {
  "files: defineUpload": `
    import { defineUpload, UploadTransportKind } from "@eskais/app-sdk/files"
    export const upload = defineUpload({
      transport: { kind: UploadTransportKind.custom, send: (file) => Promise.resolve(file.name) },
    })
  `,
  "live: defineJob": `
    import { defineJob, JobState } from "@eskais/app-sdk/live"
    export const recount = defineJob({
      id: "orders.recount",
      start: () => Promise.resolve("1"),
      status: () => Promise.resolve({ state: JobState.done, result: 1 }),
    })
  `,
  "history: defineAudit": `
    import { defineAudit } from "@eskais/app-sdk/history"
    export const audit = defineAudit({ sink: { append: () => Promise.resolve() } })
  `,
  "features: defineFlow": `
    import { defineFlow } from "@eskais/app-sdk/features"
    import { z } from "zod"
    export const signup = defineFlow({
      id: "signup",
      schema: z.object({ name: z.string(), email: z.string() }),
      steps: [{ id: "account", fields: ["name"] }, { id: "contact", fields: ["email"] }],
    })
  `,
  "settings: defineSettings": `
    import { numberField } from "@eskais/app-sdk"
    import { defineSettings } from "@eskais/app-sdk/settings"
    export const display = defineSettings({ id: "display", fields: { rows: numberField({ required: true }) }, defaults: { rows: 25 } })
  `,
  "auth: backendSession": `
    import { backendSession } from "@eskais/app-sdk/auth"
    export const account = backendSession({ user: (body) => body })
  `,
}

/** The package's English catalog, a part of it, or the whole, which only what shows text brings. */
export const catalogPart = /[\\/]i18n[\\/]catalog-en(-[\w-]+)?\.ts$/
export const wholeCatalog = /[\\/]i18n[\\/]catalog-en\.ts$/

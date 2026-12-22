export const errorsPolicy = `import { defineErrors, ErrorReason, FeedbackPlace } from "@eskais/app-sdk"
import { firebaseErrors } from "@eskais/app-sdk/auth"

export const errors = defineErrors({
  adapters: [firebaseErrors], // HttpsError, Auth and Firestore codes; details.reason wins when it's a reason
  codes: {
    // the backend's own slug, classified and worded instead of shown raw
    out_of_stock: { reason: ErrorReason.validation, message: "Out of stock." },
  },
  reasons: { [ErrorReason.conflict]: { place: FeedbackPlace.dialog } },
})

<DataLayer locale={locale} app={app} user={user} errors={errors}>…</DataLayer>

// Anywhere: classify by reason, never by message text
const error = errors.classify(thrown) // { reason: "session-expired", code, fields, … }
errors.text(error) // the catalog's errors.session-expired, or the code's own message`

export const reauth = `import { useReauthenticate } from "@eskais/app-sdk/auth/react"

// A 401 or session-expired error pauses the call; every call that fails meanwhile waits for the same
// sign-in, then runs again once. A network error never asks: it retries, and nobody is signed out.
function ReauthDialog({ email }: { email: string }) {
  const [answer, setAnswer] = useState<((done: boolean) => void) | undefined>()
  useReauthenticate(() => new Promise<boolean>((resolve) => setAnswer(() => resolve)))
  const settle = (done: boolean) => {
    answer?.(done)
    setAnswer(undefined)
  }
  return (
    <FormDialog
      open={answer !== undefined}
      onOpenChange={(open) => !open && settle(false)}
      schema={passwordSchema}
      onSubmit={async ({ password }) => {
        await authClient.signIn.email({ email, password }) // or Firebase's reauthenticateWithCredential
        settle(true)
      }}
      …
    />
  )
}`

export const idempotency = `import { defineAction, defineResource, Idempotency } from "@eskais/app-sdk"

export const invoices = defineResource("invoices", {
  // create sends one Idempotency-Key per submit and retries on a network error with the same key
  idempotency: { create: Idempotency.key, update: Idempotency.idempotent },
  …
})

export const sendInvoice = defineAction(invoices, {
  id: "invoices.send",
  label: "Send",
  idempotency: Idempotency.key, // never retried without it: a write runs once
  run: (invoice, _input, { signal, idempotencyKey }) =>
    api.sendInvoice(invoice.id, { signal, headers: { "Idempotency-Key": idempotencyKey! } }),
})`

export const actionDialog = `import { useActionDialog } from "@eskais/app-sdk/react"

function RefundDialog({ order }: { order: Order }) {
  const refund = useActionDialog(refundOrder, { on: order })
  return (
    <FormDialog
      open={refund.open}
      onOpenChange={refund.setOpen}
      schema={refundInput}
      onSubmit={refund.submit} // a second press joins the first; it closes when it succeeds
      …
    >
      {refund.errorText ? <Alert tone="destructive">{refund.errorText}</Alert> : null}
    </FormDialog>
  )
}`

export const bulkAction = `import { defineBulkAction, Idempotency } from "@eskais/app-sdk"
import { useBulkAction } from "@eskais/app-sdk/react"

export const refundOrders = defineBulkAction(orders, {
  id: "orders.refund",
  idempotency: Idempotency.key, // each row keeps its key, also when retrying the failed ones
  parallel: 4,
  each: (order, _input, { signal, idempotencyKey }) => api.refund(order.id, { signal, idempotencyKey }),
})

// ResourcePage's selection bar does this: a toast with "3 done, 2 failed", each reason, and "Retry failed"
const bulk = useBulkAction(refundOrders, { selection: view.selection })
await bulk.run(view.selection.on(rows)) // the failed rows stay selected
bulk.failed // [{ row, error: { reason: "validation", code: "already_refunded" } }]
await bulk.retryFailed()`

export const permissionsCode = `// app.ts: shared by the server and the browser. GET /api/me answers { id: 1, permissions: ["orders.write"] }
import { type CanContext, defineApp, defineResource, restService } from "@eskais/app-sdk"

export const Permission = {
  ordersWrite: "orders.write",
  ordersApprove: "orders.approve",
  ordersExport: "orders.export",
} as const

type Me = { id: number; name: string; permissions: readonly string[] }

declare module "@eskais/app-sdk" {
  interface Register { permissions: typeof Permission; user: Me } // has() takes only these names
}

const mayWrite = ({ has }: CanContext) => has(Permission.ordersWrite) || { allowed: false, reason: "You can only read orders." }

export const orders = defineResource("orders", {
  service: restService("/api/orders"),
  …,
  // everyone reads; the rest needs the permission, and a refusal says why. Hidden would leave the button out
  can: { create: mayWrite, update: mayWrite, remove: mayWrite },
})

export const app = defineApp({ resources: [orders, customers], permissions: Permission, me: () => api.me() })

// main.tsx: the screens act as the signed-in person, from GET /me or the user you pass
<DataLayer app={app} user={user} …>`

export const canCode = `export const approveOrder = defineBulkAction(orders, {
  id: "orders.approve",
  label: "Approve",
  confirm: { title: "Approve this order?" },
  // without the permission it isn't there; with it, the row says whether it can go now
  can: ({ has, row }) =>
    has(Permission.ordersApprove)
      ? row?.status !== orderStatus.values.paid || { allowed: false, reason: "Only pending orders are approved." }
      : Hidden,
  batch: (rows, _input, { signal }) => api.approve(rows.map((order) => order.id), { signal }),
})

// your own controls ask the same app
const { decision } = useAction(approveOrder, { on: row }) // allowed, or denied with the reason
const mayExport = usePermission(Permission.ordersExport) // true or false, from GET /me

// anywhere else, a route handler, a test or a script, as someone
app.as(user).check(approveOrder, { on: row }) // { kind: "denied", reason: "Only pending orders are approved." }
app.as(user).check([ResourceAction.update, orders], { on: row })`

export const pendingCode = `// The backend decides who approves what: a refund of €500 or more answers
// 202 { reason: "A manager approves refunds of €500 or more." } and waits for one
export const refund = defineAction(orders, {
  id: "orders.refund",
  label: "Refund",
  input: { amount: money({ label: "Amount", required: true, min: 1 }) },
  can: ({ has }) => has(Permission.ordersRefund),
  request: { path: "{id}/refund" },
})

const result = await app.as(user).run(refund, { on: order, input: { amount: 800 } })
// { ok: false, reason: ActionFailure.pending, message: "A manager approves refunds of €500 or more." }`

export const permissionsNext = `// admin/session.ts: the request's user, once per request
import { nextSession } from "@eskais/app-sdk/next/server"

export const getSession = nextSession(async ({ cookies }) => {
  const user = await verify(cookies.get("session")?.value) // your auth library
  return user ? app.as(user) : undefined // the same can decides on the server
})

// app/(admin)/layout.tsx: a server component hands the user to the browser as JSON
export default async function AdminLayout({ children }) {
  const session = await getSession()
  return session ? <AdminProviders user={session.user}>{children}</AdminProviders> : children
}

// admin/providers.tsx ("use client"): the browser decides with the same app
<DataLayer app={app} user={user} …>`

export const refreshCode = `export const orders = defineResource("orders", {
  // reload on focus and every 20 s while the list is shown; new orders wait behind "3 new rows"
  refresh: { onFocus: true, interval: 20_000, staleTime: 10_000, newRows: NewRows.hold },
  …
})

// one list of its own
<ResourcePage resource={orders} refresh={{ interval: 5_000 }} />

// the hook says the same: rows, newRows and showNewRows()
const { rows, newRows, showNewRows } = useResourceList(orders)`

export const dialogsCode = `"use client"
import { useDialogs } from "@eskais/app-sdk/react"

function RefundButton({ order }) {
  const dialogs = useDialogs()
  const refund = async () => {
    const reason = await dialogs.prompt({ title: "Why the refund?", required: true })
    if (reason === null) return // Cancel or Escape
    const sure = await dialogs.confirm({ title: "Refund this order?", tone: "destructive" }) // false on Escape
    if (sure) await api.refund(order.id, reason)
  }
  return <Button onClick={refund}>Refund</Button>
}

// once under the DataLayer; NavShell already renders it
<NavDialogs />`

export const rowPermissionsCode = `// GET /api/orders answers [{ id: 7, state: "paid", can: { refund: { allowed: false, reason: "Refunded already." } } }]
import { data, defineAction } from "@eskais/app-sdk"

const capability = z.object({ allowed: z.boolean(), reason: z.optional(z.string()) })

// In the resource's fields: read, never shown
can: data(z.optional(z.object({ refund: capability }))),

export const refund = defineAction(orders, {
  id: "orders.refund",
  label: "Refund",
  can: ({ has, row }) => has(Permission.ordersRefund) && (row?.can?.refund ?? true),
  request: { path: "{id}/refund" },
})
`

export const errorsPolicy = `import { defineErrors, ErrorReason, Feedback, firebaseErrors, msg } from "@eskais/app-sdk"

export const errors = defineErrors({
  adapters: [firebaseErrors], // HttpsError, Auth and Firestore codes; details.reason wins when it's a reason
  codes: {
    // the backend's own slug, classified and worded instead of shown raw
    out_of_stock: { reason: ErrorReason.validation, message: msg("orders.outOfStock") },
  },
  reasons: { [ErrorReason.conflict]: { feedback: Feedback.dialog } },
  mutations: { success: Feedback.toast }, // an action's own feedback: { success, error } wins
})

<DataLayer locale={locale} session={session} errors={errors}>…</DataLayer>

// Anywhere: classify by reason, never by message text
const error = errors.classify(thrown) // { reason: "session-expired", code, fields, … }
errors.text(error, locale) // the catalog's errors.session-expired, or the code's own message`

export const reauth = `import { useReauthenticate } from "@eskais/app-sdk/react"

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

export const invoices = defineResource<Invoice>()({
  key: "invoices",
  // create sends one Idempotency-Key per submit and retries on a network error with the same key
  idempotency: { create: Idempotency.key, update: Idempotency.idempotent },
  …
})

export const sendInvoice = defineAction<Invoice>({
  id: "invoices.send",
  resource: invoices,
  idempotency: Idempotency.key, // never retried without it: a write runs once
  run: (target, _input, { signal, idempotencyKey }) =>
    api.sendInvoice(idOf(target), { signal, headers: { "Idempotency-Key": idempotencyKey! } }),
})`

export const actionDialog = `import { useActionDialog } from "@eskais/app-sdk/react"

function RefundDialog({ order }: { order: Order }) {
  const refund = useActionDialog(refundOrder, { target: { kind: ActionTargetKind.row, row: order } })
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

export const refundOrders = defineBulkAction<Order>({
  id: "orders.refund",
  resource: orders,
  idempotency: Idempotency.key, // each row keeps its key, also when retrying the failed ones
  parallel: 4,
  each: (order, _input, { signal, idempotencyKey }) => api.refund(order.id, { signal, idempotencyKey }),
})

// ResourcePage's selection bar does this: a toast with "3 done, 2 failed", each reason, and "Retry failed"
const bulk = useBulkAction(refundOrders, { selection: view.selection })
await bulk.run(view.selection.actionTarget(rows)) // the failed rows stay selected
bulk.failed // [{ row, error: { reason: "validation", code: "already_refunded" } }]
await bulk.retryFailed()`

export const permissionsCode = `// permissions.ts: shared by the server and the browser
import { definePermissions, msg, ResourceAction } from "@eskais/app-sdk"

export const Op = { read: "read", write: "write", approve: "approve", configure: "configure" } as const
export const Role = { admin: "admin", manager: "manager", clerk: "clerk", viewer: "viewer" } as const
type Claims = { userId: string; role: Role }

export const permissions = definePermissions({
  operations: Op,
  // which operation each built-in use needs; get, restore and import follow list, remove and create
  uses: {
    [ResourceAction.list]: Op.read,
    [ResourceAction.export]: Op.read,
    [ResourceAction.create]: Op.write,
    [ResourceAction.update]: Op.write,
    [ResourceAction.remove]: Op.write,
    "settings.read": Op.configure, // a nav item's can
  },
  roles: (claims: Claims) => claims.role,
  rules: {
    roles: {
      [Role.admin]: { read: true, write: true, approve: true, configure: true },
      [Role.manager]: { read: true, write: true, approve: true },
      [Role.clerk]: { read: true, write: true },
      [Role.viewer]: { read: true, write: () => ({ allowed: false, reason: msg("permissions.readOnly") }) },
    },
    // a resource's rules narrow what the roles grant, per row when given one
    resources: {
      orders: {
        write: (ctx, row?: Order) => row === undefined || row.ownerId === ctx.claims.userId || ctx.roles.includes(Role.admin),
        approve: (ctx, row?: Order) =>
          row === undefined || row.total <= 5_000 || ctx.roles.includes(Role.admin) ||
          { allowed: false, reason: msg("permissions.overLimit") },
      },
    },
  },
})

// one line types every requires with your operations
declare module "@eskais/app-sdk" {
  interface Register {
    permissions: typeof permissions
  }
}`

export const approvalCode = `export const approveOrder = defineAction<Order>({
  id: "orders.approve",
  resource: orders,
  scope: [ActionScope.row, ActionScope.bulk],
  requires: Op.approve, // the session is asked for "approve", per row; Op.ship wouldn't compile
  confirm: { title: msg("orders.approveTitle") },
  can: (o) => (o && o.status !== OrderStatus.pending ? { allowed: false, reason: msg("orders.onlyPending") } : true),
  run: (target, _input, { signal }) => api.approve(idsOf(target), { signal }),
})

// a column or field the session can't see isn't there: tables, lists, forms, the record page, agents' exports
columns: [{ key: "number" }, { key: "margin", requires: Op.approve }]

// your own controls ask the same way
const allowed = usePermission(Op.approve, { resource: orders, row }) // true, or { allowed: false, reason }
permissions.check(Op.approve, { claims, resource: orders, row }) // anywhere, with the claims`

export const permissionsNext = `// admin/session.ts: the request's user and claims, once per request
import { nextPermissionSession } from "@eskais/app-sdk/next/server"

export const { getSession, payload } = nextPermissionSession(permissions, async ({ cookies }) => {
  const user = await verify(cookies.get("session")?.value) // your auth library
  return user ? { user, claims: { userId: user.id, role: user.role } } : undefined
})

// app/(admin)/layout.tsx: a server component hands the claims to the browser as JSON
export default async function AdminLayout({ children }) {
  const session = await payload()
  return session ? <AdminProviders payload={session}>{children}</AdminProviders> : children
}

// admin/providers.tsx: the browser rebuilds the same session from the same rules
const session = usePermissionSession(permissions, payload, locale)
<DataLayer session={session} …>`

export const refreshCode = `export const orders = defineResource<Order>()({
  key: "orders",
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
    const reason = await dialogs.prompt({ title: msg("orders.refundReason"), required: true })
    if (reason === null) return // Cancel or Escape
    const sure = await dialogs.confirm({ title: msg("orders.refundTitle"), destructive: true }) // false on Escape
    if (sure) await api.refund(order.id, reason)
  }
  return <Button onClick={refund}>{t("refund")}</Button>
}

// once under the DataLayer; NavShell already renders it
<NavDialogs />`

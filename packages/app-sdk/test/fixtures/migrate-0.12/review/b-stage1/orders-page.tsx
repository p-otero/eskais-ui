import type { AppActor } from "@eskais/app-sdk"
import { mutationOptionsOf } from "@eskais/app-sdk/query"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { Button } from "@/components/ui/button"
import { ConfirmButton } from "@/components/ui/confirm-button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

import { meQuery, orderKeys, ordersQuery, save, type Me, type Order } from "../shared/api"
import { app, exportAll, refund } from "./actions"

const money = new Intl.NumberFormat("en", { style: "currency", currency: "EUR" })

function reasonOf(decision: { kind: string; reason?: string }) {
  return decision.kind === "denied" ? decision.reason : undefined
}

function RefundButton({ order, me }: { order: Order; me: AppActor<Me> }) {
  const client = useQueryClient()
  const run = useMutation({
    ...mutationOptionsOf(refund, { me, client }),
    onSuccess: () => client.invalidateQueries({ queryKey: orderKeys.all }),
  })
  const reason = reasonOf(me.check(refund, { on: order }))
  return (
    <>
      <ConfirmButton
        agentConfirm={`Refund order ${order.number}`}
        size="sm"
        disabled={reason !== undefined || run.isPending}
        title={reason}
        onConfirm={() => run.mutate({ on: order })}
      >
        Refund
      </ConfirmButton>
      {run.error && <span role="alert">{run.error.message}</span>}
    </>
  )
}

function Orders({ me }: { me: AppActor<Me> }) {
  const orders = useQuery(ordersQuery)
  const client = useQueryClient()
  const exporting = useMutation({ ...mutationOptionsOf(exportAll, { me, client }), onSuccess: (blob) => save(blob, "orders.csv") })
  const exportReason = reasonOf(me.check(exportAll))
  if (orders.isPending) return <p>Loading…</p>
  if (orders.isError) return <p role="alert">{orders.error.message}</p>
  return (
    <section>
      <Button disabled={exportReason !== undefined || exporting.isPending} title={exportReason} onClick={() => exporting.mutate({})}>
        Export
      </Button>
      {exporting.error && <span role="alert">{exporting.error.message}</span>}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Number</TableHead>
            <TableHead>State</TableHead>
            <TableHead>Total</TableHead>
            <TableHead>Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {orders.data.map((order) => (
            <TableRow key={order.id}>
              <TableCell>{order.number}</TableCell>
              <TableCell>{order.state}</TableCell>
              <TableCell>{money.format(order.total)}</TableCell>
              <TableCell>
                <RefundButton order={order} me={me} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}

export function OrdersPage() {
  const user = useQuery(meQuery)
  if (user.data === undefined) return <p>Loading…</p>
  return <Orders me={app.as(user.data)} />
}

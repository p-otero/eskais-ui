import { DataLayer, useAction } from "@eskais/app-sdk/react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import { Button } from "@/components/ui/button"
import { NavDialogs } from "@/components/ui/nav-dialogs"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

import { meQuery, orderKeys, ordersQuery, save, type Order } from "../shared/api"
import { app, exportAll, refund } from "./actions"

const money = new Intl.NumberFormat("en", { style: "currency", currency: "EUR" })

function RefundButton({ order }: { order: Order }) {
  const client = useQueryClient()
  const action = useAction(refund, { on: order, onDone: () => client.invalidateQueries({ queryKey: orderKeys.all }) })
  return (
    <>
      <Button size="sm" {...action.props}>
        Refund
      </Button>
      {action.errorText && <span role="alert">{action.errorText}</span>}
    </>
  )
}

function Orders() {
  const orders = useQuery(ordersQuery)
  const exporting = useAction(exportAll, { onDone: (blob) => save(blob, "orders.csv") })
  if (orders.isPending) return <p>Loading…</p>
  if (orders.isError) return <p role="alert">{orders.error.message}</p>
  return (
    <section>
      <Button {...exporting.props}>Export</Button>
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
                <RefundButton order={order} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}

export function OrdersPage() {
  const client = useQueryClient()
  const user = useQuery(meQuery)
  if (user.data === undefined) return <p>Loading…</p>
  return (
    <DataLayer client={client} app={app} user={user.data}>
      <Orders />
      <NavDialogs />
    </DataLayer>
  )
}

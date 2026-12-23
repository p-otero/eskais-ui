import { DialogTrigger as DialogTriggerPart } from "@ui-sdk/react/dialog"
import type { ReactNode } from "react"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { StatusPill, StatusTone } from "@/components/ui/status-pill"

import { Section } from "../section"

type Order = {
  id: string
  customer: string
  items: string
  total: number
  status: string
  tone: StatusTone
  delivery: string
}

const orders: Order[] = [
  {
    id: "4821",
    customer: "Marta Ruiz",
    items: "Alba lamp and 2 more",
    total: 1240,
    status: "Paid",
    tone: StatusTone.success,
    delivery: "Friday, 9:00 to 13:00",
  },
  {
    id: "4822",
    customer: "Northwind",
    items: "Oak chair",
    total: 385,
    status: "Pending",
    tone: StatusTone.warning,
    delivery: "Monday, 15:00 to 19:00",
  },
  {
    id: "4823",
    customer: "Iván Costa",
    items: "Norte table, 4 chairs",
    total: 2910,
    status: "Paid",
    tone: StatusTone.success,
    delivery: "Tuesday, 9:00 to 13:00",
  },
  {
    id: "4824",
    customer: "Lena Hoffmann",
    items: "Linen curtains",
    total: 162,
    status: "Refunded",
    tone: StatusTone.neutral,
    delivery: "Returned on 12 December",
  },
]

const initials = (name: string) =>
  name
    .split(" ")
    .map((word) => word[0])
    .join("")

function OrderCard({ order, format }: { order: Order; format: Intl.NumberFormat }) {
  return (
    <Card data-morph-source="" className="relative">
      <CardHeader>
        <div className="flex items-center gap-items">
          <Avatar size="sm">
            <AvatarFallback>{initials(order.customer)}</AvatarFallback>
          </Avatar>
          <div className="flex min-w-0 flex-col">
            <CardTitle>
              <DialogTriggerPart
                payload={order.id}
                className="rounded-control text-start outline-none after:absolute after:inset-0 after:rounded-surface hover:underline focus-visible:after:ring-2 focus-visible:after:ring-ring"
              >
                {order.customer}
              </DialogTriggerPart>
            </CardTitle>
            <CardDescription>Order #{order.id}</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-between gap-items">
          <span className="text-title-sm tabular-nums">{format.format(order.total)}</span>
          <StatusPill tone={order.tone}>{order.status}</StatusPill>
        </div>
      </CardContent>
    </Card>
  )
}

function OrderDetail({ order, format, actions }: { order: Order; format: Intl.NumberFormat; actions?: ReactNode }) {
  return (
    <>
      <DialogHeader>
        <div className="flex items-center gap-items">
          <Avatar>
            <AvatarFallback>{initials(order.customer)}</AvatarFallback>
          </Avatar>
          <div className="flex min-w-0 flex-col gap-inline">
            <DialogTitle>{order.customer}</DialogTitle>
            <DialogDescription>Order #{order.id}</DialogDescription>
          </div>
        </div>
      </DialogHeader>
      <DialogBody>
        <span className="text-display-sm tabular-nums">{format.format(order.total)}</span>
        <dl className="flex flex-col gap-items text-body">
          <div className="flex items-center gap-group">
            <dt className="w-20 shrink-0 text-muted-foreground">Status</dt>
            <dd>
              <StatusPill tone={order.tone}>{order.status}</StatusPill>
            </dd>
          </div>
          <div className="flex items-center gap-group">
            <dt className="w-20 shrink-0 text-muted-foreground">Items</dt>
            <dd>{order.items}</dd>
          </div>
          <div className="flex items-center gap-group">
            <dt className="w-20 shrink-0 text-muted-foreground">Delivery</dt>
            <dd>{order.delivery}</dd>
          </div>
        </dl>
      </DialogBody>
      <DialogFooter>
        {actions ?? <Button variant="outline">Download invoice</Button>}
        <DialogClose variant="default">Done</DialogClose>
      </DialogFooter>
    </>
  )
}

/** Order cards that grow into their record, in one dialog the cards share, and go back to their place on closing. */
function MorphDemo({ locale = "en-GB" }: { locale?: string }) {
  const format = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", maximumFractionDigits: 0 })
  return (
    <Dialog morph>
      <div data-slot="morph-demo" className="grid gap-items sm:grid-cols-2 lg:grid-cols-4">
        {orders.map((order) => (
          <OrderCard key={order.id} order={order} format={format} />
        ))}
      </div>
      <DialogBackdrop />
      <DialogContent size="sm">
        {({ payload }) => {
          const order = orders.find((candidate) => candidate.id === payload)
          return order ? <OrderDetail order={order} format={format} /> : null
        }}
      </DialogContent>
    </Dialog>
  )
}

function MorphSection() {
  return (
    <Section
      title="Morph"
      description="Dialog morph: a card grows into its record and goes back to its place on closing. One dialog serves every card through its trigger's payload; focus, Escape and roles stay the dialog's. Only transform, clip-path and opacity move, it fades with nothing to return to, and under reduced motion nothing moves."
    >
      <MorphDemo />
    </Section>
  )
}

export { MorphDemo, MorphSection, OrderCard, OrderDetail, orders }
export type { Order }

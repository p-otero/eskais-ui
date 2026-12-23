import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogBackdrop, DialogClose, DialogContent } from "@/components/ui/dialog"
import { MorphDemo, OrderCard, OrderDetail, orders, type Order } from "../sections/morph-demo"

const params = new URLSearchParams(location.search)
const locale = params.get("locale") ?? "en-GB"
const format = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", maximumFractionDigits: 0 })

const longList: Order[] = Array.from({ length: 40 }, (_, index) => {
  const order = orders[index % orders.length]!
  return { ...order, id: String(5000 + index), customer: `${order.customer} ${String(index + 1)}` }
})

function LongList() {
  const [list, setList] = useState(longList)
  return (
    <Dialog morph>
      <header data-slot="morph-check-header" className="sticky top-0 z-sticky bg-background py-inset-item text-title">
        Orders
      </header>
      <div data-slot="morph-demo" className="grid gap-items sm:grid-cols-2 lg:grid-cols-4">
        {list.map((order) => (
          <OrderCard key={order.id} order={order} format={format} />
        ))}
      </div>
      <DialogBackdrop />
      <DialogContent size="sm">
        {({ payload }) => {
          const order = list.find((candidate) => candidate.id === payload)
          return order ? (
            <OrderDetail
              order={order}
              format={format}
              actions={
                <Button
                  variant="destructive"
                  data-agent-confirm=""
                  onClick={() => {
                    setList((current) => current.filter((candidate) => candidate.id !== order.id))
                  }}
                >
                  Remove
                </Button>
              }
            />
          ) : (
            <DialogClose>Close</DialogClose>
          )
        }}
      </DialogContent>
    </Dialog>
  )
}

function TwoAtOnce() {
  return (
    <div data-slot="morph-demo" className="grid grid-cols-2 gap-items">
      {orders.slice(0, 2).map((order, index) => (
        <Dialog key={order.id} morph modal={false}>
          <OrderCard order={order} format={format} />
          <DialogContent size="sm" className={index === 0 ? "start-floating end-auto" : "start-auto end-floating"}>
            <OrderDetail order={order} format={format} />
          </DialogContent>
        </Dialog>
      ))}
    </div>
  )
}

const codeOrder = orders[1]!
const codeSource = () => document.querySelector("[data-slot=morph-check-source]")

function FromCode() {
  const [open, setOpen] = useState(false)
  const [shown, setShown] = useState(true)
  const refuse = params.has("refuse")
  return (
    <div data-slot="morph-demo" className="grid gap-items sm:grid-cols-2">
      <Card data-slot="morph-check-source">
        <CardHeader>
          <CardTitle>{codeOrder.customer}</CardTitle>
          <CardDescription>Order #{codeOrder.id}</CardDescription>
        </CardHeader>
      </Card>
      <Button
        onClick={() => {
          setShown(true)
          setOpen(true)
        }}
      >
        Open from code
      </Button>
      {shown && (
        <Dialog
          morph={codeSource}
          open={open}
          onOpenChange={(next) => {
            if (next || !refuse) setOpen(next)
          }}
        >
          <DialogBackdrop />
          <DialogContent size="sm">
            <OrderDetail
              order={codeOrder}
              format={format}
              actions={
                <>
                  <Button variant="outline" onClick={() => setShown(false)}>
                    Leave the page
                  </Button>
                  <Button onClick={() => setOpen(false)}>Save</Button>
                </>
              }
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

const views = { list: LongList, two: TwoAtOnce, code: FromCode }

/**
 * Order cards that grow into their record: `view` picks a long list, two at once, or a dialog the page opens and
 * closes from code (`refuse` ignores its close requests); direction and language too.
 */
function MorphCheck() {
  const View = Object.entries(views).find(([name]) => name === params.get("view"))?.[1]
  return (
    <main dir={params.get("dir") ?? undefined} className="min-h-dvh bg-background p-inset-surface narrow:p-inline">
      {View ? <View /> : <MorphDemo locale={locale} />}
    </main>
  )
}

export { MorphCheck }

import { defineLive, LiveEventType, type LiveSink } from "@eskais/app-sdk/live"

import { orders } from "./orders"
import type { Order } from "./schemas"
import { placeOrder } from "./services"

const every = 20_000

const sinks = new Set<LiveSink<Order, number>>()

/** The shop's checkout: an order now, pushed to every open subscription as a server would. */
export async function checkout() {
  const row = await placeOrder()
  for (const sink of sinks) sink.emit({ type: LiveEventType.created, row })
}

/**
 * New orders pushed while someone works: lists under `NewRows.hold` keep them behind "1 new row", and the nav's
 * pending count follows. A real app opens an `EventSource` or a WebSocket here.
 */
export const ordersLive = defineLive(orders, {
  subscribe(sink) {
    sinks.add(sink)
    sink.ready()
    const timer = setInterval(() => void checkout(), every)
    return () => {
      clearInterval(timer)
      sinks.delete(sink)
    }
  },
})

import { defineLive, LiveEventType, type LiveEvent } from "@eskais/app-sdk"
import { z } from "zod"

import { orders } from "./resources"
import { order, type Order } from "./schemas"

const liveEvent = z.union([
  z.object({ type: z.enum([LiveEventType.created, LiveEventType.updated]), row: order }),
  z.object({ type: z.enum([LiveEventType.removed, LiveEventType.restored]), id: z.number() }),
  z.object({ type: z.literal(LiveEventType.invalidate) }),
])

function parse(data: unknown): LiveEvent<Order, number> {
  try {
    return liveEvent.parse(JSON.parse(String(data)))
  } catch {
    return { type: LiveEventType.invalidate }
  }
}

/**
 * Order changes pushed by the server (`app/api/live/orders`): the lists, records and the nav's pending count follow
 * them without polling. A dropped stream is closed and opened again by `defineLive`, with backoff.
 */
export const ordersLive = defineLive(orders, {
  subscribe(sink) {
    const source = new EventSource("/api/live/orders")
    source.addEventListener("open", () => sink.ready())
    source.addEventListener("message", (event) => sink.emit(parse(event.data)))
    source.addEventListener("error", () => sink.fail(new TypeError("The live order stream dropped.")))
    return () => source.close()
  },
})

import { defineValues } from "@eskais/app-sdk"

import { Tone } from "@/lib/tone"

import { OrderStatus } from "./schemas"

export const orderStatus = defineValues(OrderStatus, {
  messages: "resources.orders.values.status",
  tones: {
    [OrderStatus.pending]: Tone.warning,
    [OrderStatus.paid]: Tone.info,
    [OrderStatus.shipped]: Tone.success,
    [OrderStatus.cancelled]: Tone.neutral,
  },
})

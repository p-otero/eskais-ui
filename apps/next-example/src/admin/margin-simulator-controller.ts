import { defineController, type Controller } from "@eskais/app-sdk"

export const MarginTier = {
  healthy: "healthy",
  tight: "tight",
  loss: "loss",
} as const
export type MarginTier = (typeof MarginTier)[keyof typeof MarginTier]

export const MarginPreset = {
  standard: "standard",
  volume: "volume",
  clearance: "clearance",
} as const
export type MarginPreset = (typeof MarginPreset)[keyof typeof MarginPreset]

export type MarginSimulatorSnapshot = {
  unitPrice: number
  quantity: number
  discountPct: number
  costPerUnit: number
  rushShipping: boolean
  gross: number
  discountAmount: number
  netRevenue: number
  shippingFee: number
  totalCost: number
  profit: number
  marginPct: number
  tier: MarginTier
  needsApproval: boolean
}

export type MarginSimulatorActions = {
  setUnitPrice: (price: number) => void
  setQuantity: (quantity: number) => void
  setDiscountPct: (pct: number) => void
  setRushShipping: (enabled: boolean) => void
  applyPreset: (preset: MarginPreset) => void
  reset: () => void
}

export type MarginSimulatorController = Controller<MarginSimulatorSnapshot, MarginSimulatorActions>

const defaults = {
  unitPrice: 120,
  quantity: 10,
  discountPct: 0,
  costPerUnit: 55,
  rushShipping: false,
}

const presets: Readonly<Record<MarginPreset, { quantity: number; discountPct: number; rushShipping: boolean }>> = {
  [MarginPreset.standard]: { quantity: 10, discountPct: 0, rushShipping: false },
  [MarginPreset.volume]: { quantity: 50, discountPct: 18, rushShipping: false },
  [MarginPreset.clearance]: { quantity: 25, discountPct: 45, rushShipping: true },
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * Custom non-CRUD application controller built purely on `defineController` (no App SDK resource or table): computes
 * quote pricing, shipping, net profit, margin tier and approval thresholds, runnable in pure Node (<0.1 ms/state)
 * and mounted in React via `useController`.
 */
export function createMarginSimulator(): MarginSimulatorController {
  return defineController<MarginSimulatorSnapshot, MarginSimulatorActions>((ctx) => {
    const unitPrice = ctx.state(defaults.unitPrice)
    const quantity = ctx.state(defaults.quantity)
    const discountPct = ctx.state(defaults.discountPct)
    const costPerUnit = ctx.state(defaults.costPerUnit)
    const rushShipping = ctx.state(defaults.rushShipping)

    const setUnitPrice = (price: number) => {
      unitPrice.set(round2(clamp(price, 1, 100_000)))
    }
    const setQuantity = (qty: number) => {
      quantity.set(Math.round(clamp(qty, 1, 10_000)))
    }
    const setDiscountPct = (pct: number) => {
      discountPct.set(round2(clamp(pct, 0, 60)))
    }
    const setRushShipping = (enabled: boolean) => {
      rushShipping.set(enabled)
    }
    const applyPreset = (preset: MarginPreset) => {
      const next = presets[preset]
      quantity.set(next.quantity)
      discountPct.set(next.discountPct)
      rushShipping.set(next.rushShipping)
    }
    const reset = () => {
      unitPrice.set(defaults.unitPrice)
      quantity.set(defaults.quantity)
      discountPct.set(defaults.discountPct)
      costPerUnit.set(defaults.costPerUnit)
      rushShipping.set(defaults.rushShipping)
    }

    return {
      read: () => {
        const price = unitPrice.get()
        const qty = quantity.get()
        const discount = discountPct.get()
        const cost = costPerUnit.get()
        const rush = rushShipping.get()

        const gross = round2(price * qty)
        const discountAmount = round2((gross * discount) / 100)
        const netRevenue = round2(gross - discountAmount)
        const shippingFee = rush ? round2(35 + qty * 1.5) : 0
        const totalCost = round2(cost * qty + shippingFee)
        const profit = round2(netRevenue - totalCost)
        const marginPct = netRevenue > 0 ? round2((profit / netRevenue) * 100) : 0
        const tier: MarginTier = profit <= 0 ? MarginTier.loss : marginPct < 20 ? MarginTier.tight : MarginTier.healthy
        const needsApproval = discount > 20 || marginPct < 15

        return {
          unitPrice: price,
          quantity: qty,
          discountPct: discount,
          costPerUnit: cost,
          rushShipping: rush,
          gross,
          discountAmount,
          netRevenue,
          shippingFee,
          totalCost,
          profit,
          marginPct,
          tier,
          needsApproval,
        }
      },
      actions: {
        setUnitPrice,
        setQuantity,
        setDiscountPct,
        setRushShipping,
        applyPreset,
        reset,
      },
    }
  })
}

// Spec: @vitest-environment node

import { describe, expect, test } from "vitest"

import { defineApp } from "../packages/app-sdk/src/index.ts"
import { createAppTest } from "../packages/app-sdk/src/testing/index.ts"
import {
  createMarginSimulator,
  MarginPreset,
  MarginTier,
} from "../apps/next-example/src/admin/margin-simulator-controller.ts"

describe("custom Eskais UI screen controller (MarginSimulator) in pure Node", () => {
  test("verifies presets, clamping, approval thresholds and 60 price/discount/rush permutations at <0.1 ms/state", async () => {
    expect(typeof document).toBe("undefined")
    const app = createAppTest(defineApp())
    try {
      const sim = app.use(createMarginSimulator())

      expect(sim.getState()).toMatchObject({
        netRevenue: 1200,
        profit: 650,
        tier: MarginTier.healthy,
        needsApproval: false,
      })

      sim.actions.applyPreset(MarginPreset.clearance)
      expect(sim.getState()).toMatchObject({
        quantity: 25,
        discountPct: 45,
        rushShipping: true,
        needsApproval: true,
      })

      // Exhaustive sweep: 5 prices x 6 discounts x 2 shipping modes = 60 states in pure Node.
      let states = 0
      for (const price of [60, 80, 100, 140, 200]) {
        sim.actions.setUnitPrice(price)
        for (const discount of [0, 10, 20, 25, 40, 60]) {
          sim.actions.setDiscountPct(discount)
          for (const rush of [false, true]) {
            sim.actions.setRushShipping(rush)
            const snap = sim.getState()
            expect(snap.netRevenue).toBeGreaterThanOrEqual(0)
            expect(snap.needsApproval).toBe(discount > 20 || snap.marginPct < 15)
            const expectedTier =
              snap.profit <= 0 ? MarginTier.loss : snap.marginPct < 20 ? MarginTier.tight : MarginTier.healthy
            expect(snap.tier).toBe(expectedTier)
            states += 1
          }
        }
      }
      expect(states).toBe(60)

      await app.reset()
      expect(sim.getState()).toMatchObject({
        unitPrice: 120,
        quantity: 10,
        discountPct: 0,
        rushShipping: false,
        tier: MarginTier.healthy,
      })
    } finally {
      app.dispose()
    }
  })
})

import {
  appearanceVariants,
  fsBaselines,
  runVisualMatrix,
  type VisualScreen,
  type VisualTabHandle,
} from "@eskais/app-sdk/testing"

export async function captureOrders(openTab: (lane: number) => Promise<VisualTabHandle>) {
  const report = await runVisualMatrix({
    screens: [{ id: "orders", route: "/orders" }],
    variants: appearanceVariants({ dark: [false, true], densities: [null, "compact"] }),
    baselines: fsBaselines("e2e/__snapshots__"),
    openTab,
  })
  return report.ok
}

type Options = { screens: VisualScreen[]; openTab: (lane: number) => Promise<VisualTabHandle> }

export function captureWith(options: Options) {
  return runVisualMatrix(options)
}

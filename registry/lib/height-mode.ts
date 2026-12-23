/** How tall a view is: `fill` takes its parent's height, `auto` grows with its content. */
export const HeightMode = {
  fill: "fill",
  auto: "auto",
} as const
export type HeightMode = (typeof HeightMode)[keyof typeof HeightMode]

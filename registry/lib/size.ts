/** A component's size step, for the components that come in small, medium and large (or two of them). */
export const Size = {
  sm: "sm",
  md: "md",
  lg: "lg",
} as const
export type Size = (typeof Size)[keyof typeof Size]

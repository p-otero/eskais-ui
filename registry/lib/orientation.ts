/** Which way a list, a scrollbar or a group runs. */
export const Orientation = {
  horizontal: "horizontal",
  vertical: "vertical",
} as const
export type Orientation = (typeof Orientation)[keyof typeof Orientation]

/** A layout axis: `x` runs along a line of text, `y` down the page. */
export const Axis = {
  x: "x",
  y: "y",
} as const
export type Axis = (typeof Axis)[keyof typeof Axis]

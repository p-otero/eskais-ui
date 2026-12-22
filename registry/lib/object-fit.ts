/** How an image fills a box, as CSS `object-fit` names it: whole inside it (`contain`), or covering it (`cover`). */
export const ObjectFit = {
  contain: "contain",
  cover: "cover",
} as const
export type ObjectFit = (typeof ObjectFit)[keyof typeof ObjectFit]

/** Which way a sorted column runs, in the words of `aria-sort`, so a header can pass it straight through. */
export const SortDirection = {
  ascending: "ascending",
  descending: "descending",
} as const
export type SortDirection = (typeof SortDirection)[keyof typeof SortDirection]

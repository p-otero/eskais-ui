import type { KnownColumn } from "./resource-types.ts"

/** What a resource says of the money under `key`. */
export const declaredMoney = ({ columns }: { columns: readonly KnownColumn[] }, key: string) =>
  columns.find((entry) => entry.key === key)

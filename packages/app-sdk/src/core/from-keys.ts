import { assumeType } from "./assume.ts"

/** A record with every one of `keys`: `fromKeys<{ readonly [K in V]: string }>(list, labelOf)`. */
export function fromKeys<Shape extends object>(
  keys: readonly (keyof Shape & (string | number))[],
  valueOf: (key: keyof Shape & (string | number)) => Shape[keyof Shape],
): Shape {
  // Workaround: TypeScript types `Object.fromEntries` by `string`, whatever the keys of its entries.
  return assumeType<Shape>(Object.fromEntries(keys.map((key) => [key, valueOf(key)])))
}

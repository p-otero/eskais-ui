import { ReadType, type ReadSchema } from "./schema.ts"

/** `first`'s order, with what only `second` has placed after what comes before it there. */
export function merged(first: readonly string[], second: readonly string[]): string[] {
  const order = [...first]
  second.forEach((key, index) => {
    if (order.includes(key)) return
    const before = second.slice(0, index).findLast((each) => order.includes(each))
    order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, key)
  })
  return order
}

export const isScalar = (read: ReadSchema) =>
  !(read.type === ReadType.object || (read.type === ReadType.array && read.item?.type === ReadType.object))

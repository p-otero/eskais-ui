/**
 * What some columns read of a row, for `listWith`, `sourceFor` and `useResource`: each one's own path, and those its
 * money's currency takes from a related record (`"invoice.currency"`).
 */
export function pathsOf(
  columns: readonly { readonly key: string; readonly reads?: readonly string[] | undefined }[],
): string[] {
  return [...new Set(columns.flatMap(({ key, reads = [] }) => [key, ...reads]))]
}

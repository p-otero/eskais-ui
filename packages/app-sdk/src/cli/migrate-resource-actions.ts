import type { MigrationNote } from "./migrate-source.ts"
import { appSdkImports } from "./migrate-source.ts"

const annotated =
  /(\bactions\s*:\s*\(\s*\))\s*:\s*(?:readonly\s+unknown\s*\[\s*\]|ReadonlyArray\s*<\s*unknown\s*>|unknown\s*\[\s*\])\s*=>/gu

/**
 * 0.13 types `resource.actions()` from its `actions` option, and a resource and its actions may name each other: the
 * `(): readonly unknown[]` 0.12 needed to break the circle would now hide each action's row, input and result.
 */
export function migrateResourceActions(source: string): { source: string; notes: MigrationNote[] } {
  const defines = appSdkImports(source).some((declaration) =>
    declaration.names.some((name) => name.name === "defineResource" && !name.type),
  )
  return { source: defines ? source.replace(annotated, "$1 =>") : source, notes: [] }
}

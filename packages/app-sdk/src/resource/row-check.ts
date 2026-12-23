import type { CheckedResource } from "./row-misfits.ts"

declare const process: { readonly env: { readonly NODE_ENV?: string } }

/**
 * In development, says in the console which fields the backend's rows don't fit, once per field. A production build
 * neither checks nor carries what does.
 */
export function checkRows(resource: CheckedResource, rows: readonly unknown[]): void {
  try {
    // Perf: the literal is written out here, so a production bundle drops the branch with the module it imports.
    if (process.env.NODE_ENV !== "production")
      import("./row-misfits.ts").then(({ warnMisfits }) => warnMisfits(resource, rows)).catch(() => {})
  } catch {
    // Spec: a page that nothing bundled has no `process`, and isn't checked.
  }
}

"use client"

import type { QueryClient } from "@tanstack/query-core"
import { useEffect } from "react"

declare const process: { readonly env: { readonly NODE_ENV?: string } }

/** In development, says which fields the records a `DataLayer` reads don't fit. */
export function useRecordCheck(client: QueryClient): void {
  useEffect(() => {
    let stop = () => {}
    let isGone = false
    try {
      // Perf: written out, as in `checkRows`.
      if (process.env.NODE_ENV !== "production")
        import("../record-check.ts")
          .then(({ checkRecordsRead }) => {
            if (!isGone) stop = checkRecordsRead(client)
          })
          .catch(() => {})
    } catch {
      // Spec: a page that nothing bundled has no `process`, and isn't checked.
    }
    return () => {
      isGone = true
      stop()
    }
  }, [client])
}

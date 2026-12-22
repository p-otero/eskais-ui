import { useCallback, useEffect, useState } from "react"

import type { TicketFilters, TicketStatus } from "./types"

const statuses: readonly string[] = ["open", "resolved"]

function read(): TicketFilters {
  const params = new URLSearchParams(window.location.search)
  const status = params.get("status")
  const page = Number(params.get("page") ?? "1")
  return {
    status: status !== null && statuses.includes(status) ? (status as TicketStatus) : undefined,
    q: params.get("q") ?? undefined,
    page: Number.isInteger(page) && page > 0 ? page : 1,
  }
}

function write(filters: TicketFilters) {
  const params = new URLSearchParams()
  if (filters.status) params.set("status", filters.status)
  if (filters.q) params.set("q", filters.q)
  if (filters.page > 1) params.set("page", String(filters.page))
  const search = params.toString()
  window.history.pushState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}`)
}

/** The list's filters, kept in the address so a reload or a shared link opens the same list. */
export function useUrlFilters() {
  const [filters, setFilters] = useState(read)
  useEffect(() => {
    const onPop = () => setFilters(read())
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [])
  const update = useCallback((change: Partial<TicketFilters>) => {
    setFilters((current) => {
      const next = { ...current, page: 1, ...change }
      write(next)
      return next
    })
  }, [])
  return [filters, update] as const
}

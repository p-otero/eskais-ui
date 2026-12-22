import { useEffect, useState } from "react"

import { listTickets } from "./api"
import { TicketForm } from "./ticket-form"
import { TicketRow } from "./ticket-row"
import { pageSize, type TicketPage, type TicketStatus } from "./types"
import { useUrlFilters } from "./use-url-filters"

export function TicketsPage() {
  const [filters, setFilters] = useUrlFilters()
  const [data, setData] = useState<TicketPage>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    listTickets(filters, controller.signal)
      .then((page) => {
        setData(page)
        setError(undefined)
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [filters, reload])

  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / pageSize))

  return (
    <main>
      <h1>Tickets</h1>
      <div role="search">
        <label>
          Status
          <select
            value={filters.status ?? ""}
            onChange={(event) => setFilters({ status: (event.target.value || undefined) as TicketStatus | undefined })}
          >
            <option value="">All</option>
            <option value="open">Open</option>
            <option value="resolved">Resolved</option>
          </select>
        </label>
        <label>
          Search
          <input type="search" value={filters.q ?? ""} onChange={(event) => setFilters({ q: event.target.value })} />
        </label>
      </div>
      {error === undefined ? null : <p role="alert">{error}</p>}
      {loading && data === undefined ? (
        <p>Loading…</p>
      ) : (
        <ul aria-label="Tickets" aria-busy={loading}>
          {data?.items.map((ticket) => (
            <TicketRow key={ticket.id} ticket={ticket} onError={setError} />
          ))}
        </ul>
      )}
      <nav aria-label="Pages">
        <button type="button" disabled={filters.page <= 1} onClick={() => setFilters({ page: filters.page - 1 })}>
          Previous
        </button>
        <span>
          Page {filters.page} of {pages}
        </span>
        <button type="button" disabled={filters.page >= pages} onClick={() => setFilters({ page: filters.page + 1 })}>
          Next
        </button>
      </nav>
      <TicketForm onCreated={() => setReload((count) => count + 1)} />
    </main>
  )
}

import { TotalKind } from "@eskais/app-sdk"
import { useDataLayer, useErrorText, useResourceList, useView } from "@eskais/app-sdk/react"
import { useState } from "react"

import { tickets, TicketStatus } from "./resources"
import { TicketForm } from "./ticket-form"
import { TicketRow } from "./ticket-row"
import { pageSize } from "./types"

export function TicketsPage() {
  const { view, state } = useView(tickets, undefined, { size: pageSize })
  const list = useResourceList(tickets, { view })
  const { errors } = useDataLayer()
  const errorText = useErrorText()
  const [writeError, setWriteError] = useState<string>()
  const error = list.error === undefined ? writeError : errorText(errors.classify(list.error))
  const total = list.total.kind === TotalKind.none ? 0 : list.total.value
  const pages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <main>
      <h1>Tickets</h1>
      <div role="search">
        <label>
          Status
          <select
            value={state.filter.status ?? ""}
            onChange={(event) => view.setFilter("status", event.target.value === "" ? undefined : event.target.value)}
          >
            <option value="">All</option>
            <option value={TicketStatus.open}>Open</option>
            <option value={TicketStatus.resolved}>Resolved</option>
          </select>
        </label>
        <label>
          Search
          <input type="search" value={state.search} onChange={(event) => view.setSearch(event.target.value)} />
        </label>
      </div>
      {error === undefined ? null : <p role="alert">{error}</p>}
      {list.isLoading ? (
        <p>Loading…</p>
      ) : (
        <ul aria-label="Tickets" aria-busy={list.isFetching}>
          {list.rows.map((ticket) => (
            <TicketRow key={ticket.id} ticket={ticket} onError={setWriteError} />
          ))}
        </ul>
      )}
      <nav aria-label="Pages">
        <button type="button" disabled={state.page <= 1} onClick={() => view.setPage(state.page - 1)}>
          Previous
        </button>
        <span>
          Page {state.page} of {pages}
        </span>
        <button type="button" disabled={state.page >= pages} onClick={() => view.setPage(state.page + 1)}>
          Next
        </button>
      </nav>
      <TicketForm onCreated={() => list.refetch()} />
    </main>
  )
}

import { pageSize, type Ticket, type TicketFilters, type TicketPage } from "./types"

export type FieldErrors = Partial<Record<keyof Ticket, string>>

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fields: FieldErrors = {},
  ) {
    super(message)
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: init?.body === undefined ? init?.headers : { "Content-Type": "application/json", ...init.headers },
  })
  const body: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const { message, errors } = (body ?? {}) as { message?: string; errors?: { field: string; message: string }[] }
    const fields = Object.fromEntries((errors ?? []).map((error) => [error.field, error.message]))
    throw new ApiError(message ?? `Request failed (${String(response.status)})`, response.status, fields)
  }
  return body as T
}

export function listTickets(filters: TicketFilters, signal?: AbortSignal): Promise<TicketPage> {
  const params = new URLSearchParams()
  if (filters.status) params.set("status", filters.status)
  if (filters.q) params.set("q", filters.q)
  params.set("page", String(filters.page))
  params.set("size", String(pageSize))
  return request(`/api/tickets?${params.toString()}`, { signal })
}

export function createTicket(input: Pick<Ticket, "title" | "priority">): Promise<Ticket> {
  return request("/api/tickets", { method: "POST", body: JSON.stringify(input) })
}

export function setResolved(id: number, resolved: boolean): Promise<Ticket> {
  return request(`/api/tickets/${String(id)}`, { method: "PATCH", body: JSON.stringify({ resolved }) })
}

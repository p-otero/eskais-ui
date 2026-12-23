import type { Ticket } from "./types"

export async function setResolved(id: number, resolved: boolean): Promise<Ticket> {
  const response = await fetch(`/api/tickets/${String(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resolved }),
  })
  const body: unknown = await response.json().catch(() => undefined)
  if (!response.ok)
    throw new Error(
      (body as { message?: string } | undefined)?.message ?? `Request failed (${String(response.status)})`,
    )
  return body as Ticket
}

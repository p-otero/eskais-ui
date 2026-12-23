async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" },
  })
  const body = (await response.json().catch(() => ({}))) as { message?: string }
  if (!response.ok) throw new Error(body.message ?? response.statusText)
  return body as T
}

export function archiveInvoice(id: number): Promise<unknown> {
  return call(`/api/invoices/${String(id)}/archive`, { method: "POST" })
}

export function payInvoices(ids: readonly number[]): Promise<{ paid: number }> {
  return call("/api/invoices/batch-pay", { method: "POST", body: JSON.stringify({ ids }) })
}

export function syncStatus(): Promise<{ pending: number }> {
  return call("/api/sync")
}

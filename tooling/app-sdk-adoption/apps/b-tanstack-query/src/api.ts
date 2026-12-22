export type InvoiceStatus = "open" | "paid"

export type Invoice = { id: number; number: string; customer: string; total: number; status: InvoiceStatus }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" },
  })
  const body = (await response.json().catch(() => ({}))) as { message?: string }
  if (!response.ok) throw new Error(body.message ?? response.statusText)
  return body as T
}

export const invoiceKeys = {
  all: ["invoices"] as const,
  list: (status: InvoiceStatus | undefined) => ["invoices", "list", status ?? "all"] as const,
}

export function listInvoices(status: InvoiceStatus | undefined): Promise<Invoice[]> {
  const query = status === undefined ? "" : `?status=${status}`
  return call<{ items: Invoice[] }>(`/api/invoices${query}`).then((page) => page.items)
}

export function archiveInvoice(id: number): Promise<Invoice> {
  return call(`/api/invoices/${String(id)}/archive`, { method: "POST" })
}

export function payInvoices(ids: readonly number[]): Promise<{ paid: number }> {
  return call("/api/invoices/batch-pay", { method: "POST", body: JSON.stringify({ ids }) })
}

export function syncStatus(): Promise<{ pending: number }> {
  return call("/api/sync")
}

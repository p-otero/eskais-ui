// The app's backend, faked in memory: what the dev server and the tests answer `/api` with. Not part of the app.

export type Invoice = { id: number; number: string; customer: string; total: number; status: "open" | "paid" }

const customers = ["Acme", "Globex", "Initech", "Umbrella", "Hooli", "Vandelay"]

export type Backend = {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  /** Every request, as `METHOD /path?query` and its body when it has one. */
  requests: { line: string; body: unknown }[]
  invoices: () => Invoice[]
  setPending: (count: number) => void
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

export function createBackend(): Backend {
  const invoices: Invoice[] = customers.map((customer, index) => ({
    id: index + 1,
    number: `INV-${String(index + 1).padStart(3, "0")}`,
    customer,
    total: 120 + index * 35,
    status: index % 3 === 2 ? "paid" : "open",
  }))
  const archived = new Set<number>()
  const requests: Backend["requests"] = []
  let pending = 2

  const answer = async (request: Request, body: unknown): Promise<Response> => {
    const url = new URL(request.url)
    const path = url.pathname
    if (request.method === "GET" && path === "/api/invoices") {
      const status = url.searchParams.get("status")
      const rows = invoices.filter((row) => !archived.has(row.id) && (status === null || row.status === status))
      return json(200, { items: rows, total: rows.length })
    }
    if (request.method === "GET" && path === "/api/sync") return json(200, { pending })
    const archive = /^\/api\/invoices\/(\d+)\/archive$/.exec(path)
    if (request.method === "POST" && archive !== null) {
      const invoice = invoices.find((row) => row.id === Number(archive[1]))
      if (invoice === undefined) return json(404, { message: "Not found." })
      if (invoice.status === "open")
        return json(409, { message: `${invoice.number} is still open: mark it paid before archiving it.` })
      archived.add(invoice.id)
      return json(200, invoice)
    }
    if (request.method === "POST" && path === "/api/invoices/batch-pay") {
      const ids = (body as { ids?: number[] } | undefined)?.ids ?? []
      for (const invoice of invoices) if (ids.includes(invoice.id)) invoice.status = "paid"
      return json(200, { paid: ids.length })
    }
    return json(404, { message: "Not found." })
  }

  return {
    requests,
    invoices: () => invoices.filter((row) => !archived.has(row.id)).map((row) => ({ ...row })),
    setPending: (count) => {
      pending = count
    },
    async fetch(input, init) {
      const request = input instanceof Request ? input : new Request(new URL(String(input), "http://localhost"), init)
      const text = request.method === "GET" ? "" : await request.text()
      const body: unknown = text === "" ? undefined : JSON.parse(text)
      const url = new URL(request.url)
      requests.push({ line: `${request.method} ${url.pathname}${url.search}`, body })
      return answer(request, body)
    },
  }
}

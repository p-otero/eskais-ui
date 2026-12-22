// Spec: a REST backend in memory for the apps built on App SDK: the contract `restService` speaks (`?page=&size=&sort=&q=`
// and filters, `{ items, total }`, `{ message, code, errors }` on a failure), plus each app's own routes.

export type Row = { id: number } & Record<string, unknown>

export type Collections = Record<string, Row[]>

/** One of an app's own endpoints: a response, or `undefined` to leave the request to the collections. */
export type Route = (
  request: Request,
  url: URL,
  body: unknown,
  data: Collections,
) => Response | undefined | Promise<Response | undefined>

export type FakeBackend = {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  /** Every request, as `METHOD /path?query`, with its JSON body. */
  requests: { line: string; body: unknown }[]
  rows: (collection: string) => Row[]
}

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

const reserved = new Set(["page", "size", "sort", "q", "ids", "include"])

function matches(row: Row, url: URL) {
  for (const name of new Set(url.searchParams.keys())) {
    if (reserved.has(name)) continue
    const wanted = url.searchParams.getAll(name).flatMap((value) => value.split(","))
    if (!wanted.includes(String(row[name]))) return false
  }
  const q = url.searchParams.get("q")?.toLowerCase()
  return q === undefined || Object.values(row).some((value) => String(value).toLowerCase().includes(q))
}

function sorted(rows: Row[], sort: string | null) {
  if (sort === null || sort === "") return rows
  const [field = "id", direction = "asc"] = sort.split(/[.,]/)
  const sign = direction === "desc" ? -1 : 1
  return rows.toSorted((a, b) =>
    String(a[field]) < String(b[field]) ? -sign : String(a[field]) > String(b[field]) ? sign : 0,
  )
}

/** A backend over `collections`; `routes` answer first, and `validate` refuses a create or update with field errors. */
export function createFakeRest(
  collections: Collections,
  {
    routes = [],
    validate = () => undefined,
  }: {
    routes?: readonly Route[]
    validate?: (collection: string, row: Row, data: Collections) => { field: string; message: string }[] | undefined
  } = {},
): FakeBackend {
  const data: Collections = Object.fromEntries(
    Object.entries(collections).map(([name, rows]) => [name, rows.map((row) => ({ ...row }))]),
  )
  const requests: FakeBackend["requests"] = []

  const answer = async (request: Request, url: URL, body: unknown): Promise<Response> => {
    for (const route of routes) {
      // oxlint-disable-next-line no-await-in-loop -- the first route that answers wins, in order
      const response = await route(request, url, body, data)
      if (response !== undefined) return response
    }
    const [, api, name, id] = url.pathname.split("/")
    const rows = name === undefined ? undefined : data[name]
    if (api !== "api" || rows === undefined) return json(404, { message: "Not found.", code: "not_found" })
    if (request.method === "GET" && id === undefined) {
      const ids = url.searchParams.getAll("ids").flatMap((value) => value.split(","))
      if (ids.length > 0) {
        const items = rows.filter((row) => ids.includes(String(row.id)))
        return json(200, { items, total: items.length })
      }
      const page = Number(url.searchParams.get("page") ?? "1")
      const size = Number(url.searchParams.get("size") ?? "25")
      const matching = sorted(
        rows.filter((row) => matches(row, url)),
        url.searchParams.get("sort"),
      )
      return json(200, { items: matching.slice((page - 1) * size, page * size), total: matching.length })
    }
    const row = rows.find((candidate) => String(candidate.id) === id)
    if (request.method === "GET")
      return row === undefined ? json(404, { message: "Not found.", code: "not_found" }) : json(200, row)
    if (request.method === "POST" && id === undefined) {
      const created = {
        ...(body as Record<string, unknown>),
        id: Math.max(0, ...rows.map((candidate) => candidate.id)) + 1,
      }
      const errors = validate(name ?? "", created, data)
      if (errors !== undefined)
        return json(422, { message: "Check the highlighted fields.", code: "validation", errors })
      rows.unshift(created)
      return json(201, created)
    }
    if (row === undefined) return json(404, { message: "Not found.", code: "not_found" })
    if (request.method === "PATCH" || request.method === "PUT") {
      const next = { ...row, ...(body as Record<string, unknown>), id: row.id }
      const errors = validate(name ?? "", next, data)
      if (errors !== undefined)
        return json(422, { message: "Check the highlighted fields.", code: "validation", errors })
      Object.assign(row, next)
      return json(200, row)
    }
    if (request.method === "DELETE") {
      rows.splice(rows.indexOf(row), 1)
      return new Response(null, { status: 204 })
    }
    return json(405, { message: "Method not allowed." })
  }

  return {
    requests,
    rows: (collection) => (data[collection] ?? []).map((row) => ({ ...row })),
    async fetch(input, init) {
      const request = input instanceof Request ? input : new Request(new URL(String(input), "http://localhost"), init)
      const url = new URL(request.url)
      const text = request.method === "GET" || request.method === "HEAD" ? "" : await request.text()
      const body: unknown = text === "" ? undefined : JSON.parse(text)
      requests.push({ line: `${request.method} ${url.pathname}${url.search}`, body })
      return answer(request, url, body)
    },
  }
}

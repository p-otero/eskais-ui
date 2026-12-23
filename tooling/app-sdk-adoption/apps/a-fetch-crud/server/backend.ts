// The app's backend, faked in memory: what the dev server and the tests answer `/api` with. Not part of the app.

export type Ticket = { id: number; title: string; priority: "low" | "high"; resolved: boolean; locked: boolean }

const seed: Ticket[] = [
  "Printer jam",
  "Printer out of toner",
  "Mouse double-clicks",
  "VPN drops at noon",
  "Laptop fan is loud",
  "Printer offline on floor 3",
  "Monitor flickers",
  "Keyboard missing a key",
  "Printer prints blank pages",
  "Mouse cursor jumps",
  "Wi-Fi slow in room 2",
  "Projector has no signal",
].map((title, index) => ({
  id: index + 1,
  title,
  priority: index % 3 === 0 ? "high" : "low",
  resolved: index % 4 === 1,
  locked: index === 3,
}))

const pageSize = 5

export type Backend = {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  /** Every request, as `METHOD /path?query`. */
  requests: string[]
  /** Holds every answer until the returned function is called. */
  hold: () => () => void
  tickets: () => Ticket[]
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

export function createBackend(): Backend {
  const tickets = seed.map((ticket) => ({ ...ticket }))
  const requests: string[] = []
  let held: Promise<void> | undefined

  const list = (url: URL) => {
    const status = url.searchParams.get("status")
    const q = url.searchParams.get("q")?.toLowerCase() ?? ""
    const page = Number(url.searchParams.get("page") ?? "1")
    const size = Number(url.searchParams.get("size") ?? String(pageSize))
    const matching = tickets.filter(
      (ticket) =>
        (status === null || (status === "resolved") === ticket.resolved) && ticket.title.toLowerCase().includes(q),
    )
    return json(200, { items: matching.slice((page - 1) * size, page * size), total: matching.length })
  }

  const create = (body: { title?: string; priority?: Ticket["priority"] }) => {
    const title = body.title?.trim() ?? ""
    if (title.length < 3)
      return json(422, {
        message: "The ticket can't be saved.",
        errors: [{ field: "title", message: "Title must be at least 3 characters." }],
      })
    if (tickets.some((ticket) => ticket.title.toLowerCase() === title.toLowerCase()))
      return json(409, { message: `A ticket titled "${title}" already exists.` })
    const ticket: Ticket = {
      id: Math.max(...tickets.map((row) => row.id)) + 1,
      title,
      priority: body.priority ?? "low",
      resolved: false,
      locked: false,
    }
    tickets.unshift(ticket)
    return json(201, ticket)
  }

  const update = (id: number, body: Partial<Ticket>) => {
    const ticket = tickets.find((row) => row.id === id)
    if (ticket === undefined) return json(404, { message: `Ticket #${String(id)} doesn't exist.` })
    if (ticket.locked) return json(409, { message: `Ticket #${String(id)} is locked by its assignee.` })
    if (body.resolved !== undefined) ticket.resolved = body.resolved
    if (body.title !== undefined) ticket.title = body.title
    return json(200, ticket)
  }

  const answer = async (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    const match = /^\/api\/tickets(?:\/(\d+))?$/.exec(url.pathname)
    if (match === null) return json(404, { message: "Not found." })
    const id = match[1] === undefined ? undefined : Number(match[1])
    if (request.method === "GET" && id === undefined) return list(url)
    if (request.method === "GET" && id !== undefined) {
      const ticket = tickets.find((row) => row.id === id)
      return ticket === undefined ? json(404, { message: "Not found." }) : json(200, ticket)
    }
    if (request.method === "POST" && id === undefined) return create(await request.json())
    if (request.method === "PATCH" && id !== undefined) return update(id, await request.json())
    return json(405, { message: "Method not allowed." })
  }

  return {
    requests,
    tickets: () => tickets.map((ticket) => ({ ...ticket })),
    hold() {
      let release = () => {}
      held = new Promise((resolve) => {
        release = () => {
          held = undefined
          resolve()
        }
      })
      return release
    },
    async fetch(input, init) {
      const request = input instanceof Request ? input : new Request(new URL(String(input), "http://localhost"), init)
      const url = new URL(request.url)
      requests.push(`${request.method} ${url.pathname}${url.search}`)
      const response = await answer(request)
      if (held !== undefined) await held
      return response
    },
  }
}

// The app's backend, faked in memory: what the dev server and the tests answer `/api` with. Not part of the app.
// It isn't REST: one aggregated payload with an ETag, and RPC calls that answer 200 with `{ error }` when refused.

export type Project = { id: string; name: string; openTasks: number; lastUpdate: string | null }

export type Backend = {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  /** Every request: `METHOD /path`, the `If-None-Match` it sent and the status it got. */
  requests: { line: string; ifNoneMatch: string | null; status: number; body: unknown }[]
  projects: () => Project[]
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } })

export function createBackend(): Backend {
  const projects: Project[] = [
    { id: "atlas", name: "Atlas", openTasks: 4, lastUpdate: null },
    { id: "beacon", name: "Beacon", openTasks: 0, lastUpdate: "Shipped the beta." },
    { id: "comet", name: "Comet", openTasks: 2, lastUpdate: null },
  ]
  let version = 1
  const requests: Backend["requests"] = []

  const rpc = (name: string, body: Record<string, unknown>) => {
    const project = projects.find((row) => row.id === body.projectId)
    if (project === undefined) return json(200, { error: "That project doesn't exist any more." })
    if (name === "archiveProject") {
      if (project.openTasks > 0)
        return json(200, { error: `${project.name} has ${String(project.openTasks)} open tasks: close them first.` })
      projects.splice(projects.indexOf(project), 1)
    } else if (name === "postUpdate") {
      const text = typeof body.text === "string" ? body.text.trim() : ""
      if (text === "") return json(200, { error: "Write something before posting." })
      project.lastUpdate = text
    } else return json(404, { error: `No call named ${name}.` })
    version += 1
    return json(200, { ok: true })
  }

  const answer = (request: Request, body: unknown) => {
    const path = new URL(request.url).pathname
    if (request.method === "GET" && path === "/api/state") {
      const etag = `"v${String(version)}"`
      if (request.headers.get("If-None-Match") === etag)
        return new Response(null, { status: 304, headers: { ETag: etag } })
      return json(200, { projects, version }, { ETag: etag })
    }
    const call = /^\/api\/rpc\/(\w+)$/.exec(path)
    if (request.method === "POST" && call !== null) return rpc(call[1] ?? "", (body ?? {}) as Record<string, unknown>)
    return json(404, { error: "Not found." })
  }

  return {
    requests,
    projects: () => projects.map((row) => ({ ...row })),
    async fetch(input, init) {
      const request = input instanceof Request ? input : new Request(new URL(String(input), "http://localhost"), init)
      const text = request.method === "GET" ? "" : await request.text()
      const body: unknown = text === "" ? undefined : JSON.parse(text)
      const response = answer(request, body)
      const url = new URL(request.url)
      requests.push({
        line: `${request.method} ${url.pathname}`,
        ifNoneMatch: request.headers.get("If-None-Match"),
        status: response.status,
        body,
      })
      return response
    },
  }
}

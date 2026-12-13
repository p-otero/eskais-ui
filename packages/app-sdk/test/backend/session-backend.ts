export type BenchUser = { id: number; name: string; email: string; role: string }

export const avery: BenchUser = { id: 1, name: "Avery Quill", email: "avery@tasks.example", role: "admin" }

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })

const sidOf = (cookie: string | null) => /(?:^|;\s*)sid=([^;]+)/u.exec(cookie ?? "")?.[1]

/**
 * The session contract of app-sdk-bench's plain REST apps: `POST /api/session { email }` sets `sid`, `GET` reads it,
 * `DELETE` ends it, and any other `/api` call without it answers 401.
 */
export function benchBackend(options: { springErrors?: boolean } = {}) {
  const sessions = new Map<string, BenchUser>()
  const calls: { method: string; url: string; headers: Headers }[] = []
  const handle = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const request = new Request(
      input instanceof URL || typeof input === "string" ? new URL(input, "http://backend.test") : input,
      init,
    )
    const url = new URL(request.url)
    calls.push({ method: request.method, url: `${url.pathname}${url.search}`, headers: request.headers })
    const sid = sidOf(request.headers.get("cookie"))
    const user = sid === undefined ? undefined : sessions.get(sid)
    if (url.pathname === "/api/session") {
      if (request.method === "POST") {
        const body: unknown = await request.json()
        const email = typeof body === "object" && body !== null && "email" in body ? String(body.email) : ""
        if (email === "" || email !== avery.email) {
          if (options.springErrors === true)
            return json(400, {
              errors: [{ entity: "Session", property: "email", message: "No account with this email." }],
            })
          const code = email === "" ? "required" : "unknown_email"
          const message = email === "" ? "Enter your email." : "No account with this email."
          return json(422, {
            message: "Validation failed.",
            code: "validation_failed",
            errors: [{ field: "email", code, message }],
          })
        }
        const id = `s${String(sessions.size + 1)}`
        sessions.set(id, avery)
        return json(200, { user: avery }, { "set-cookie": `sid=${id}; Path=/; HttpOnly; SameSite=Lax` })
      }
      if (request.method === "DELETE") {
        if (sid !== undefined) sessions.delete(sid)
        return new Response(null, { status: 204, headers: { "set-cookie": "sid=; Path=/; Max-Age=0" } })
      }
      return user ? json(200, { user }) : json(401, { message: "Not signed in.", code: "unauthenticated" })
    }
    if (!user) return json(401, { message: "Not signed in.", code: "unauthenticated" })
    return json(200, { items: [], total: 0 })
  }
  return { handle, calls, sessions, signInAs: (sid: string) => sessions.set(sid, avery) }
}

import type { Account } from "./account"
import { Role } from "./permissions"

export const accounts: readonly Account[] = [
  { id: 1, name: "Ana Ruiz", email: "ana@backoffice.example", role: Role.admin },
  { id: 2, name: "Marc Soler", email: "marc@backoffice.example", role: Role.manager },
  { id: 3, name: "Lucía Vidal", email: "lucia@backoffice.example", role: Role.clerk },
  { id: 4, name: "Pau Ferrer", email: "pau@backoffice.example", role: Role.viewer },
]

export const sessionCookie = "backoffice-session"

const notSignedIn = () => Response.json({ message: "Not signed in.", code: "unauthenticated" }, { status: 401 })

function accountOf(request: Request) {
  const cookie = request.headers.get("cookie") ?? ""
  const id = new RegExp(`(?:^|;\\s*)${sessionCookie}=(\\d+)`, "u").exec(cookie)?.[1]
  return accounts.find((account) => String(account.id) === id)
}

function emailOf(body: unknown) {
  return typeof body === "object" && body !== null && "email" in body && typeof body.email === "string"
    ? body.email.trim().toLowerCase()
    : ""
}

async function signIn(request: Request) {
  const email = emailOf(await request.json().catch(() => undefined))
  const account = accounts.find((entry) => entry.email === email)
  if (!account) {
    const code = email === "" ? "required" : "unknown_email"
    const message = email === "" ? "Enter your email." : "No account with this email."
    return Response.json(
      { message: "Validation failed.", code: "validation_failed", errors: [{ field: "email", code, message }] },
      { status: 422 },
    )
  }
  const cookie = `${sessionCookie}=${String(account.id)}; Path=/; HttpOnly; SameSite=Lax`
  return Response.json({ user: account }, { headers: { "set-cookie": cookie } })
}

// Spec: the session API of the backend this app talks to, in the shape app-sdk-bench's backends answer. It runs in
// this process so the example needs no second server: `app/api/session` serves it to the browser, and
// `serverBackend` calls it as the server would call the real one. A real backend sets an opaque session id.
export async function sessionBackend(request: Request): Promise<Response> {
  if (request.method === "POST") return signIn(request)
  if (request.method === "DELETE")
    return new Response(null, { status: 204, headers: { "set-cookie": `${sessionCookie}=; Path=/; Max-Age=0` } })
  const account = accountOf(request)
  return account ? Response.json({ user: account }) : notSignedIn()
}

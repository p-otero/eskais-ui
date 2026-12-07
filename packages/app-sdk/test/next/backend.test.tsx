import { describe, expect, test, vi } from "vitest"

import { backendSession, createSession, defineNav, ErrorReason, navItem } from "../../src/index.ts"
import {
  backendProxy,
  createBackend,
  navPage,
  nextSession,
  nextSessionGuard,
  resourceHandler,
} from "../../src/next/server/index.ts"
import { backoffice } from "../fixtures.ts"
import { avery, benchBackend, type BenchUser } from "../backend/session-backend.ts"

const incoming = vi.hoisted(() => ({ headers: new Headers() }))

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve(new Map()),
  headers: () => Promise.resolve(incoming.headers),
}))

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND")
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`)
  },
}))

function request(cookie?: string) {
  incoming.headers = new Headers({
    "accept-language": "es-ES",
    "user-agent": "test",
    ...(cookie === undefined ? {} : { cookie }),
  })
}

function serverSetup() {
  const server = benchBackend()
  const backend = createBackend({ baseUrl: "http://backend.test", fetch: server.handle })
  const account = backendSession<BenchUser>()
  const getSession = nextSession(async () => {
    const user = await account.read({ backend })
    return user === null ? undefined : createSession({ user })
  })
  return { server, backend, account, getSession }
}

describe("createBackend", () => {
  test("forwards the request's cookie and language, and nothing else unless asked", async () => {
    const { server, backend } = serverSetup()
    server.signInAs("s1")
    request("sid=s1; theme=dark")
    await backend.get("/api/projects")
    const sent = server.calls.at(-1)!
    expect(sent.url).toBe("/api/projects")
    expect(sent.headers.get("cookie")).toBe("sid=s1; theme=dark")
    expect(sent.headers.get("accept-language")).toBe("es-ES")
    expect(sent.headers.get("user-agent")).not.toBe("test")
  })

  test("reads the session once per request on the server, and nobody without the cookie", async () => {
    const { server, getSession } = serverSetup()
    server.signInAs("s1")
    request("sid=s1")
    expect((await getSession())?.user).toEqual(avery)
    request()
    const anonymous = serverSetup()
    await expect(anonymous.getSession()).resolves.toBeUndefined()
  })
})

describe("nextSessionGuard", () => {
  test("requireSession redirects to the sign-in page with the page asked for", async () => {
    const { getSession } = serverSetup()
    request()
    const { requireSession } = nextSessionGuard(getSession)
    await expect(requireSession("/projects/1")).rejects.toThrow("NEXT_REDIRECT /sign-in?next=%2Fprojects%2F1")
  })

  test("requireSession resolves with the session of a signed-in person", async () => {
    const { server, getSession } = serverSetup()
    server.signInAs("s2")
    request("sid=s2")
    const { requireSession } = nextSessionGuard(getSession)
    expect((await requireSession("/projects")).user).toEqual(avery)
  })

  test("the sign-in page sends a signed-in person on, and keeps `next` on this origin", async () => {
    const signedOut = serverSetup()
    request()
    const guard = nextSessionGuard(signedOut.getSession, { home: "/projects" })
    await expect(guard.signInPage({ next: "/tickets/4" })).resolves.toBe("/tickets/4")
    await expect(guard.signInPage(Promise.resolve({ next: "//evil.example" }))).resolves.toBe("/projects")
    await expect(guard.signInPage({ next: "/sign-in?next=/x" })).resolves.toBe("/projects")

    const signedIn = serverSetup()
    signedIn.server.signInAs("s3")
    request("sid=s3")
    const back = nextSessionGuard(signedIn.getSession, { home: "/projects" })
    await expect(back.signInPage({ next: "/tickets/4" })).rejects.toThrow("NEXT_REDIRECT /tickets/4")
  })

  test("navPage with `signIn` sends a signed-out request there with the page and its query", async () => {
    const { getSession } = serverSetup()
    request()
    const nav = defineNav({ items: [navItem(backoffice().customers)] })
    const page = navPage(nav, { render: () => null, session: getSession, signIn: "/sign-in" })
    await expect(
      page.Page({
        params: Promise.resolve({ path: ["customers"] }),
        searchParams: Promise.resolve({ status: "blocked" }),
      }),
    ).rejects.toThrow("NEXT_REDIRECT /sign-in?next=%2Fcustomers%3Fstatus%3Dblocked")
  })
})

describe("resourceHandler with requireSignIn", () => {
  test("answers 401 unauthorized without a signed-in session, and serves a signed-in one", async () => {
    const { server, getSession } = serverSetup()
    const { customers } = backoffice()
    const handler = resourceHandler(customers, { session: getSession, requireSignIn: true })
    const context = { params: Promise.resolve({}) }
    request()
    const refused = await handler.GET(new Request("http://app.test/api/customers"), context)
    expect(refused.status).toBe(401)
    expect(await refused.json()).toMatchObject({ reason: ErrorReason.unauthorized })
    server.signInAs("s4")
    request("sid=s4")
    const served = await handler.GET(new Request("http://app.test/api/customers"), { params: Promise.resolve({}) })
    expect(served.status).toBe(200)
  })
})

describe("backendProxy", () => {
  test("passes the request to the same path on the backend and its Set-Cookie back", async () => {
    const server = benchBackend()
    const proxy = backendProxy({ baseUrl: "http://backend.test", fetch: server.handle })
    const signIn = await proxy.POST(
      new Request("http://app.test/api/session?x=1", {
        method: "POST",
        headers: { "content-type": "application/json", host: "app.test" },
        body: JSON.stringify({ email: avery.email }),
      }),
    )
    expect(signIn.status).toBe(200)
    expect(await signIn.json()).toEqual({ user: avery })
    const cookie = signIn.headers.getSetCookie()[0]!
    expect(cookie).toMatch(/^sid=s1;.*HttpOnly/u)
    expect(server.calls.at(-1)).toMatchObject({ method: "POST", url: "/api/session?x=1" })
    expect(server.calls.at(-1)!.headers.get("host")).not.toBe("app.test")

    const read = await proxy.GET(new Request("http://app.test/api/session", { headers: { cookie: "sid=s1" } }))
    expect(await read.json()).toEqual({ user: avery })
    const gone = await proxy.GET(new Request("http://app.test/api/projects"))
    expect(gone.status).toBe(401)
  })
})

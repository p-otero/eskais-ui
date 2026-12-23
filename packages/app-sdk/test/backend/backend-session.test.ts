import { runGoverned } from "../../src/action/governed.ts"
import { afterEach, describe, expect, test, vi } from "vitest"

import {
  TargetKind,
  defineErrors,
  ErrorReason,
  onSessionEnd,
  ServiceFailure,
  SessionEndReason,
} from "../../src/index.ts"
import { backendSession, createBackendClient, type SignInInput } from "../../src/entry/auth.ts"
import { featureLabelsEn, featureLabelsEs } from "../../src/testing/index.ts"
import { isRecord, signInErrors } from "../../src/entry/blocks.ts"
import { Operation } from "../../src/index.ts"
import { SignInCode } from "../../src/backend/backend-session.ts"
import { avery, benchBackend, type BenchUser } from "./session-backend.ts"

const none = { kind: TargetKind.none } as const

function setup(options: { springErrors?: boolean; cookie?: string } = {}) {
  const server = benchBackend(options)
  const backend = createBackendClient({
    fetch: server.handle,
    headers: (): Record<string, string> => (options.cookie === undefined ? {} : { cookie: options.cookie }),
  })
  return { server, account: backendSession<BenchUser>({ backend }) }
}

async function rejection(promise: Promise<unknown>) {
  const caught: unknown = await promise.then(
    () => undefined,
    (error: unknown) => error,
  )
  if (!(caught instanceof ServiceFailure)) throw new Error(`Expected a ServiceFailure, got ${String(caught)}`)
  return caught.error
}

const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

describe("backendSession", () => {
  test("reads the user behind the cookie, and nobody on a 401", async () => {
    const signedIn = setup({ cookie: "sid=s1" })
    signedIn.server.signInAs("s1")
    await expect(signedIn.account.read()).resolves.toEqual(avery)
    await expect(setup().account.read()).resolves.toBeNull()
  })

  test("any other failure of the read rejects, so a backend that's down isn't a sign-out", async () => {
    const account = backendSession({
      backend: createBackendClient({ fetch: () => Promise.resolve(new Response("{}", { status: 503 })) }),
    })
    expect((await rejection(account.read())).status).toBe(503)
  })

  test("the server passes its own backend to `read`", async () => {
    const server = benchBackend()
    server.signInAs("s9")
    const account = backendSession<BenchUser>()
    const forwarding = createBackendClient({ fetch: server.handle, headers: () => ({ cookie: "sid=s9" }) })
    await expect(account.read({ backend: forwarding, signal: new AbortController().signal })).resolves.toEqual(avery)
  })

  test("signing in posts the email and resolves with the user", async () => {
    const { server, account } = setup()
    await expect(runGoverned(account.signIn, none, { email: avery.email })).resolves.toEqual(avery)
    expect(server.calls.at(-1)).toMatchObject({ method: "POST", url: "/api/session" })
  })

  test("an unknown email fails on the email field, in the reader's language", async () => {
    const { account } = setup()
    const error = await rejection(runGoverned(account.signIn, none, { email: "nobody@tasks.example" }))
    expect(error.fields).toEqual([
      { path: "email", code: SignInCode.unknownEmail, message: "No account with this email." },
    ])
    expect(signInErrors(error, featureLabelsEs.session, "x")).toEqual({
      form: undefined,
      fields: { email: "No hay ninguna cuenta con este correo." },
    })
    const empty = await rejection(runGoverned(account.signIn, none, { email: "" }))
    expect(signInErrors(empty, featureLabelsEn.session, "x").fields).toEqual({ email: "Enter your email." })
  })

  test("Spring's 400 lands on the email field as the backend wrote it", async () => {
    const { account } = setup({ springErrors: true })
    const error = await rejection(runGoverned(account.signIn, none, { email: "x@y.z" }))
    expect(signInErrors(error, featureLabelsEn.session, "x").fields).toEqual({ email: "No account with this email." })
  })

  test("a 401 to the sign-in is wrong credentials, never a session end", async () => {
    const reauthenticate = vi.fn(() => true)
    const errors = defineErrors({ reauthenticate })
    const account = backendSession<BenchUser, SignInInput>({
      backend: createBackendClient({
        fetch: () => Promise.resolve(Response.json({ message: "Bad credentials." }, { status: 401 })),
      }),
    })
    const error = await rejection(runGoverned(account.signIn, none, { email: "a@b.c", password: "nope" }, { errors }))
    expect(reauthenticate).not.toHaveBeenCalled()
    expect(error).toMatchObject({ reason: ErrorReason.validation, code: SignInCode.invalidCredentials })
    expect(signInErrors(error, featureLabelsEn.session, "x")).toEqual({
      form: "The email or password isn't right.",
      fields: {},
    })
  })

  test("signing out ends the session first, then deletes it; a 401 counts as signed out", async () => {
    const order: string[] = []
    stops.push(
      onSessionEnd((ending) => {
        order.push(`end:${ending.reason}`)
      }),
    )
    const { server, account } = setup({ cookie: "sid=s1" })
    server.signInAs("s1")
    await runGoverned(account.signOut, none)
    order.push(...server.calls.map((call) => `${call.method} ${call.url}`))
    expect(order).toEqual([`end:${SessionEndReason.logout}`, "DELETE /api/session"])
    expect(server.sessions.size).toBe(0)

    const gone = backendSession({
      backend: createBackendClient({ fetch: () => Promise.resolve(Response.json({}, { status: 401 })) }),
    })
    await expect(runGoverned(gone.signOut, none)).resolves.toBeUndefined()
  })

  test("a 401 on any call ends the session and opens the sign-in page with the page the person was on", async () => {
    const ended: string[] = []
    stops.push(onSessionEnd((ending) => void ended.push(ending.reason)))
    window.history.replaceState(null, "", "/projects/1?status=todo")
    const onExpired = vi.fn()
    const server = benchBackend()
    const account = backendSession({ onExpired })
    const errors = defineErrors({ reauthenticate: account.reauthenticate })
    const backend = createBackendClient({ fetch: server.handle, errors })
    const error = await rejection(errors.run(() => backend.get("/api/projects"), { operation: Operation.query }))
    expect(error.reason).toBe(ErrorReason.unauthorized)
    expect(ended).toEqual([SessionEndReason.expired])
    expect(onExpired).toHaveBeenCalledWith("/sign-in?next=%2Fprojects%2F1%3Fstatus%3Dtodo")

    window.history.replaceState(null, "", "/sign-in")
    await account.reauthenticate(errors.classify({ status: 401 }))
    expect(onExpired).toHaveBeenCalledTimes(1)
    window.history.replaceState(null, "", "/")
  })

  test("the paths and the user's shape are the app's to set", async () => {
    const fetch = vi.fn((_input: RequestInfo | URL) => Promise.resolve(Response.json({ id: 1, name: "Avery" })))
    const account = backendSession({
      path: "/auth/me",
      backend: createBackendClient({ fetch }),
      user: (body) => (isRecord(body) ? String(body.name) : null),
    })
    await expect(account.read()).resolves.toBe("Avery")
    expect(fetch.mock.calls[0]![0]).toBe("/auth/me")
  })
})

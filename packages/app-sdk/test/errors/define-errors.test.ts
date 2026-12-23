import { describe, expect, test, vi } from "vitest"

import en from "../../locales/en.json"
import es from "../../locales/es.json"
import {
  appError,
  defineErrors,
  defineLocale,
  ErrorMessage,
  ErrorReason,
  FeedbackPlace,
  httpServiceError,
  Idempotency,
  msg,
  responseErrors,
  restService,
  ServiceErrorKind,
  ServiceFailure,
  serviceError,
  type CallContext,
} from "../../src/index.ts"
import { firebaseErrors } from "../../src/entry/auth.ts"
import { Operation } from "../../src/index.ts"
import { failure } from "../fixtures.ts"

const quick = { retry: { delay: () => 0 } }

function failing(errors: readonly Error[], value = "ok") {
  const contexts: CallContext[] = []
  const call = vi.fn(async (context: CallContext) => {
    contexts.push(context)
    await Promise.resolve()
    const next = errors[contexts.length - 1]
    if (next !== undefined) throw next
    return value
  })
  return { call, contexts }
}

const offline = new TypeError("Failed to fetch")

function firebaseError(code: string, details?: unknown) {
  return Object.assign(new Error(code), { name: "FirebaseError", code, details })
}
const expired = new ServiceFailure(httpServiceError(401, { detail: "jwt expired" }))

describe("defineErrors: classification", () => {
  const errors = defineErrors({
    adapters: [firebaseErrors, responseErrors],
    codes: { card_declined: { reason: ErrorReason.validation, message: msg("payments.declined") } },
  })

  test("classifies by status, kind and code, never by the message", () => {
    expect(errors.classify({ status: 401, message: "404 in text" }).reason).toBe(ErrorReason.unauthorized)
    expect(errors.classify({ status: 403 }).reason).toBe(ErrorReason.forbidden)
    expect(errors.classify({ status: 404 }).reason).toBe(ErrorReason.notFound)
    expect(errors.classify({ status: 409 }).reason).toBe(ErrorReason.conflict)
    expect(errors.classify({ status: 429 }).reason).toBe(ErrorReason.rateLimited)
    expect(errors.classify({ status: 504 }).reason).toBe(ErrorReason.timeout)
    expect(errors.classify({ status: 500 }).reason).toBe(ErrorReason.server)
    expect(errors.classify(offline).reason).toBe(ErrorReason.network)
    expect(errors.classify(new DOMException("slow", "TimeoutError"))).toMatchObject({
      reason: ErrorReason.timeout,
      retryable: true,
    })
    expect(errors.classify(new DOMException("stop", "AbortError")).reason).toBe(ErrorReason.aborted)
    expect(errors.classify(new Error("weird")).reason).toBe(ErrorReason.unknown)
    const fields = errors.classify(httpServiceError(422, { errors: [{ field: "email", defaultMessage: "taken" }] }))
    expect(fields).toMatchObject({ reason: ErrorReason.validation, fields: [{ path: "email" }] })
  })

  test("reads a problem body's reason and code", () => {
    expect(errors.classify(httpServiceError(401, { reason: "session-expired" })).reason).toBe(
      ErrorReason.sessionExpired,
    )
    expect(errors.classify(httpServiceError(402, { code: "card_declined" }))).toMatchObject({
      reason: ErrorReason.validation,
      code: "card_declined",
    })
  })

  test("adapts Firebase errors and a thrown Response", () => {
    const https = { name: "FirebaseError", code: "functions/failed-precondition", message: "x", details: {} }
    expect(errors.classify(https).reason).toBe(ErrorReason.conflict)
    const withReason = { ...https, details: { reason: "session-expired" } }
    expect(errors.classify(withReason).reason).toBe(ErrorReason.sessionExpired)
    const declined = { ...https, code: "functions/invalid-argument", details: { reason: "card_declined" } }
    expect(errors.classify(declined)).toMatchObject({ reason: ErrorReason.validation, code: "card_declined" })
    expect(errors.classify({ code: "auth/network-request-failed", message: "" }).reason).toBe(ErrorReason.network)
    expect(errors.classify({ code: "auth/requires-recent-login", message: "" }).reason).toBe(ErrorReason.sessionExpired)
    expect(errors.classify(new Response(null, { status: 429 })).reason).toBe(ErrorReason.rateLimited)
  })

  test("words each reason from the catalog, a code's own message first, and never the raw message", () => {
    const locale = defineLocale("es", { base: es, messages: { payments: { declined: "Tarjeta rechazada." } } })
    const raw = errors.classify(new ServiceFailure(serviceError(ServiceErrorKind.server, "ERR_INTERNAL_42")))
    expect(errors.text(raw, locale)).toBe(es.errors.server)
    expect(errors.text(errors.classify(httpServiceError(400, { code: "card_declined" })), locale)).toBe(
      "Tarjeta rechazada.",
    )
    expect(errors.text(errors.classify(offline), defineLocale("en", { messages: en }))).toBe(en.errors.network)
  })

  test("decides the place: the code's, the reason's, an edit conflict's dialog, then the app's, then a toast", () => {
    const policy = defineErrors({
      codes: { card_declined: { reason: ErrorReason.validation, place: FeedbackPlace.page } },
      reasons: { [ErrorReason.conflict]: { place: FeedbackPlace.dialog } },
    })
    const validation = policy.classify(httpServiceError(422, {}))
    expect(policy.place(validation)).toBe(FeedbackPlace.inline)
    expect(policy.place(validation, { operation: Operation.mutation })).toBe(FeedbackPlace.toast)
    expect(policy.place(validation, { operation: Operation.mutation, place: FeedbackPlace.page })).toBe(
      FeedbackPlace.page,
    )
    expect(policy.place(policy.classify(httpServiceError(400, { code: "card_declined" })))).toBe(FeedbackPlace.page)
    expect(policy.place(policy.classify({ status: 409 }), { operation: Operation.mutation })).toBe(FeedbackPlace.dialog)
    const stale = policy.classify(httpServiceError(412, {}))
    expect(policy.place(stale, { operation: Operation.mutation, place: FeedbackPlace.page })).toBe(FeedbackPlace.dialog)
    expect(policy.place(policy.classify(new DOMException("", "AbortError")), { operation: Operation.mutation })).toBe(
      FeedbackPlace.silent,
    )
  })
})

describe("defineErrors: the server's message", () => {
  const english = defineLocale("en", { messages: en })
  const lastAdmin = httpServiceError(409, { detail: "You can't deactivate the last admin." })
  const crash = httpServiceError(500, { message: "NullPointerException" })

  test("keeps a body's detail, message or error.message, and never a status line or a network error", () => {
    expect(lastAdmin.serverMessage).toBe("You can't deactivate the last admin.")
    expect(httpServiceError(409, { message: "Name taken." }).serverMessage).toBe("Name taken.")
    expect(httpServiceError(409, { error: { code: "name_taken", message: "Name taken." } })).toMatchObject({
      code: "name_taken",
      serverMessage: "Name taken.",
    })
    expect(httpServiceError(409, { title: "Conflict", error: "Conflict" }).serverMessage).toBeUndefined()
    expect(httpServiceError(409, undefined, "Conflict").serverMessage).toBeUndefined()
    expect(httpServiceError(502, "<html>Bad gateway</html>").serverMessage).toBeUndefined()
    const errors = defineErrors({ adapters: [responseErrors] })
    expect(errors.classify(offline).serverMessage).toBeUndefined()
    expect(errors.classify(new Response(null, { status: 409, statusText: "Conflict" })).serverMessage).toBeUndefined()
    const thrown = Object.assign(new Error("Request failed with status 409"), { status: 409 })
    expect(errors.classify(thrown)).not.toHaveProperty("serverMessage")
    expect(errors.classify({ status: 409, body: { message: "Name taken." } }).serverMessage).toBe("Name taken.")
  })

  test("shows the server's sentence by default, and the catalog's words with messageSource catalog", () => {
    const errors = defineErrors()
    expect(errors.text(errors.classify(lastAdmin), english)).toBe("You can't deactivate the last admin.")
    const catalog = defineErrors({ messageSource: ErrorMessage.catalog })
    expect(catalog.text(catalog.classify(lastAdmin), english)).toBe(en.errors.conflict)
  })

  test("shows the server's words where the app opts in, and the catalog's when none came", () => {
    const errors = defineErrors({ messageSource: ErrorMessage.server })
    expect(errors.text(errors.classify(lastAdmin), english)).toBe("You can't deactivate the last admin.")
    expect(errors.text(errors.classify(httpServiceError(409, undefined, "Conflict")), english)).toBe(en.errors.conflict)
    expect(errors.text(errors.classify(offline), english)).toBe(en.errors.network)
  })

  test("a code's source wins over its reason's, and a reason's over the options'", () => {
    const errors = defineErrors({
      messageSource: ErrorMessage.server,
      reasons: { [ErrorReason.server]: { messageSource: ErrorMessage.catalog } },
      codes: {
        last_admin: { messageSource: ErrorMessage.server },
        stale: { messageSource: ErrorMessage.catalog, message: "Reload and try again." },
      },
    })
    expect(errors.text(errors.classify(crash), english)).toBe(en.errors.server)
    const coded = errors.classify(httpServiceError(500, { code: "last_admin", message: "Keep one admin." }))
    expect(errors.text(coded, english)).toBe("Keep one admin.")
    const stale = errors.classify(httpServiceError(409, { code: "stale", message: "row version 3 != 4" }))
    expect(errors.text(stale, english)).toBe("Reload and try again.")
  })

  test("per reason, only that reason shows the server's words", () => {
    const errors = defineErrors({
      messageSource: ErrorMessage.catalog,
      reasons: { [ErrorReason.conflict]: { messageSource: ErrorMessage.server } },
    })
    expect(errors.text(errors.classify(lastAdmin), english)).toBe("You can't deactivate the last admin.")
    expect(errors.text(errors.classify(crash), english)).toBe(en.errors.server)
  })

  test("leaves field errors to the fields", () => {
    const errors = defineErrors({ messageSource: ErrorMessage.server })
    const invalid = errors.classify(
      httpServiceError(422, { detail: "Invalid input.", errors: [{ field: "email", message: "Taken." }] }),
    )
    expect(errors.fieldTexts(invalid, english)).toEqual({ email: "Taken." })
  })

  test("a 419 is an expired session", () => {
    expect(defineErrors().classify({ status: 419 }).reason).toBe(ErrorReason.sessionExpired)
  })
})

describe("defineErrors: run", () => {
  test("a query retries a retryable reason with backoff, and stops on one that isn't", async () => {
    const delays: number[] = []
    const errors = defineErrors({ retry: { attempts: 2, delay: (attempt) => (delays.push(attempt), 0) } })
    const flaky = failing([offline, new ServiceFailure(httpServiceError(503, {}))])
    expect(await errors.run(flaky.call, { operation: Operation.query })).toBe("ok")
    expect(flaky.call).toHaveBeenCalledTimes(3)
    expect(delays).toEqual([0, 1])
    const missing = failing([new ServiceFailure(httpServiceError(404, {}))])
    expect(await failure(errors.run(missing.call, { operation: Operation.query }))).toMatchObject({
      reason: ErrorReason.notFound,
    })
    expect(missing.call).toHaveBeenCalledTimes(1)
  })

  test("a mutation never retries unless it's idempotent or keyed", async () => {
    const errors = defineErrors(quick)
    const plain = failing([offline])
    expect(await failure(errors.run(plain.call, { operation: Operation.mutation }))).toMatchObject({
      reason: ErrorReason.network,
    })
    expect(plain.call).toHaveBeenCalledTimes(1)
    const idempotent = failing([offline])
    await errors.run(idempotent.call, { operation: Operation.mutation, idempotency: Idempotency.idempotent })
    expect(idempotent.call).toHaveBeenCalledTimes(2)
    expect(idempotent.contexts[0]?.idempotencyKey).toBeUndefined()
  })

  test("a keyed mutation sends one key on every retry, and a given key wins", async () => {
    const errors = defineErrors(quick)
    const keyed = failing([offline, offline])
    await errors.run(keyed.call, { operation: Operation.mutation, idempotency: Idempotency.key })
    const keys = keyed.contexts.map((context) => context.idempotencyKey)
    expect(keys).toHaveLength(3)
    expect(new Set(keys).size).toBe(1)
    expect(keys[0]).toMatch(/^[\da-f]{8}-[\da-f]{4}-4/u)
    const given = failing([offline])
    await errors.run(given.call, { operation: Operation.mutation, idempotencyKey: "submit-1" })
    expect(given.contexts.map((context) => context.idempotencyKey)).toEqual(["submit-1", "submit-1"])
  })

  test("an expired session pauses the calls, shares one re-authentication and runs each again once", async () => {
    const gate = Promise.withResolvers<boolean>()
    const reauthenticate = vi.fn(() => gate.promise)
    const errors = defineErrors({ ...quick, reauthenticate })
    const a = failing([expired], "a")
    const b = failing([expired], "b")
    const write = failing([expired], "write")
    const running = Promise.all([
      errors.run(a.call, { operation: Operation.query }),
      errors.run(b.call, { operation: Operation.query }),
      errors.run(write.call, { operation: Operation.mutation }),
    ])
    await vi.waitFor(() => expect(reauthenticate).toHaveBeenCalledTimes(1))
    expect(a.call).toHaveBeenCalledTimes(1)
    gate.resolve(true)
    expect(await running).toEqual(["a", "b", "write"])
    expect(reauthenticate).toHaveBeenCalledTimes(1)
    expect(write.call).toHaveBeenCalledTimes(2)
  })

  test("retries after re-authenticating once only, and fails when the person doesn't sign in", async () => {
    const reauthenticate = vi.fn(() => true)
    const errors = defineErrors({ ...quick, reauthenticate })
    const always = failing([expired, expired, expired])
    expect(await failure(errors.run(always.call, { operation: Operation.query }))).toMatchObject({
      reason: ErrorReason.unauthorized,
    })
    expect(always.call).toHaveBeenCalledTimes(2)
    const refused = defineErrors({ reauthenticate: () => false })
    const call = failing([expired])
    expect(await failure(refused.run(call.call, { operation: Operation.query }))).toMatchObject({
      reason: ErrorReason.unauthorized,
    })
  })

  test("a call that failed before another re-authenticated runs again without asking twice", async () => {
    const reauthenticate = vi.fn(() => true)
    const errors = defineErrors({ ...quick, reauthenticate })
    const slow = Promise.withResolvers<string>()
    let tries = 0
    const late = errors.run(
      () => {
        tries += 1
        return tries === 1 ? slow.promise : Promise.resolve("late")
      },
      { operation: Operation.query },
    )
    await errors.run(failing([expired]).call, { operation: Operation.query })
    slow.reject(expired)
    expect(await late).toBe("late")
    expect(reauthenticate).toHaveBeenCalledTimes(1)
  })

  test("a network error never asks to sign in again", async () => {
    const reauthenticate = vi.fn(() => true)
    const errors = defineErrors({ retry: { attempts: 0 }, reauthenticate })
    const call = failing([offline, firebaseError("auth/network-request-failed")])
    expect(await failure(errors.run(call.call, { operation: Operation.query }))).toMatchObject({
      reason: ErrorReason.network,
    })
    expect(reauthenticate).not.toHaveBeenCalled()
    const firebase = defineErrors({ adapters: [firebaseErrors], retry: { attempts: 0 }, reauthenticate })
    const flaky = failing([firebaseError("auth/network-request-failed")])
    expect((await failure(firebase.run(flaky.call, { operation: Operation.query }))).reason).toBe(ErrorReason.network)
    expect(reauthenticate).not.toHaveBeenCalled()
  })

  test("a handler a dialog registers wins over the option until it's removed", async () => {
    const fromOption = vi.fn(() => false)
    const errors = defineErrors({ reauthenticate: fromOption })
    const dialog = vi.fn(() => true)
    const remove = errors.onReauthenticate(dialog)
    expect(await errors.run(failing([expired]).call, { operation: Operation.query })).toBe("ok")
    remove()
    await failure(errors.run(failing([expired]).call, { operation: Operation.query }))
    expect(dialog).toHaveBeenCalledTimes(1)
    expect(fromOption).toHaveBeenCalledTimes(1)
  })

  test("aborting stops the wait between retries and the wait for re-authentication", async () => {
    const errors = defineErrors({ retry: { delay: () => 60_000 } })
    const controller = new AbortController()
    const waiting = errors.run(failing([offline]).call, { operation: Operation.query, signal: controller.signal })
    controller.abort()
    expect(await failure(waiting)).toMatchObject({ kind: ServiceErrorKind.aborted })
    const never = defineErrors({ reauthenticate: () => new Promise<boolean>(() => {}) })
    const second = new AbortController()
    const paused = never.run(failing([expired]).call, { operation: Operation.query, signal: second.signal })
    second.abort()
    expect(await failure(paused)).toMatchObject({ kind: ServiceErrorKind.aborted })
    const before = new AbortController()
    before.abort()
    const call = failing([])
    await failure(errors.run(call.call, { operation: Operation.query, signal: before.signal }))
    expect(call.call).not.toHaveBeenCalled()
  })

  test("appError makes an error with its kind, and restService sends the key as Idempotency-Key", async () => {
    expect(appError(ErrorReason.sessionExpired)).toMatchObject({
      kind: ServiceErrorKind.forbidden,
      reason: ErrorReason.sessionExpired,
      retryable: false,
    })
    const headers: Headers[] = []
    const service = restService<{ id: number }, number>("/api/payments", {
      fetch: (_input, init) => {
        headers.push(new Headers(init?.headers))
        return Promise.resolve(Response.json({ id: 1 }))
      },
    })
    await service.create({}, { signal: new AbortController().signal, idempotencyKey: "k-1" })
    await service.get(1, { signal: new AbortController().signal, idempotencyKey: "k-1" })
    expect(headers.map((entry) => entry.get("idempotency-key"))).toEqual(["k-1", null])
  })
})

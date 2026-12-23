import { describe, expect, test } from "vitest"

import es from "../../locales/es.json"
import { appLocale } from "../../src/i18n/app-locale.ts"
import { dataLabelsEn } from "../../src/testing/index.ts"
import {
  defineErrors,
  defineLocale,
  decisionOf,
  DecisionKind,
  RefusalKind,
  toDecision,
  FeedbackPlace,
  httpServiceError,
  problemDetailError,
  ErrorReason,
  ServiceErrorKind,
  ServiceFailure,
} from "../../src/index.ts"
import { ActionRefusedError } from "../../src/index.ts"
import { Operation } from "../../src/index.ts"
import { toServiceError } from "../../src/entry/blocks.ts"
import { Oversight } from "../../src/index.ts"
import { combine } from "../../src/core/decision.ts"

describe("toServiceError", () => {
  test("maps statuses to kinds, retryable only for network failures and 5xx", () => {
    expect(toServiceError({ status: 404 })).toMatchObject({ kind: ServiceErrorKind.notFound, retryable: false })
    expect(toServiceError({ status: 403 })).toMatchObject({ kind: ServiceErrorKind.forbidden, retryable: false })
    expect(toServiceError({ status: 409 })).toMatchObject({ kind: ServiceErrorKind.conflict, retryable: false })
    expect(toServiceError({ status: 503 })).toMatchObject({ kind: ServiceErrorKind.server, retryable: true })
    expect(toServiceError(new TypeError("Failed to fetch"))).toMatchObject({
      kind: ServiceErrorKind.network,
      retryable: true,
    })
    expect(toServiceError(new DOMException("stop", "AbortError"))).toMatchObject({ kind: ServiceErrorKind.aborted })
    expect(toServiceError("boom")).toMatchObject({ kind: ServiceErrorKind.server, message: "boom" })
  })

  test("only fetch's own TypeError is a network failure; any other is a bug, not retried", async () => {
    for (const message of ["fetch failed", "Load failed", "NetworkError when attempting to fetch resource."])
      expect(toServiceError(new TypeError(message))).toMatchObject({ kind: ServiceErrorKind.network })
    const bug = new TypeError("Cannot read properties of undefined (reading 'y')")
    expect(toServiceError(bug)).toMatchObject({ kind: ServiceErrorKind.server, reason: ErrorReason.unknown })
    let calls = 0
    const call = () => {
      calls += 1
      return Promise.reject(bug)
    }
    await defineErrors({ retry: { delay: () => 0 } })
      .run(call, { operation: Operation.query })
      .catch(() => undefined)
    expect(calls).toBe(1)
  })

  test("a call its caller aborts with a reason of its own is an abort, and a timeout signal a timeout", async () => {
    const errors = defineErrors()
    const left = new AbortController()
    left.abort("left")
    const failure = await errors
      .run(() => Promise.resolve(1), { operation: Operation.query, signal: left.signal })
      .catch((error: unknown) => error)
    expect(toServiceError(failure).kind).toBe(ServiceErrorKind.aborted)
    expect(errors.place(errors.classify(failure))).toBe(FeedbackPlace.silent)
    const timedOut = AbortSignal.abort(new DOMException("late", "TimeoutError"))
    const late = await errors
      .run(() => Promise.resolve(1), { operation: Operation.query, signal: timedOut })
      .catch((error: unknown) => error)
    expect(toServiceError(late).kind).toBe(ServiceErrorKind.network)
  })

  test("reads field errors from Spring, RFC 9457 and JSON:API bodies", () => {
    const spring = httpServiceError(400, {
      message: "Validation failed",
      errors: [{ field: "email", defaultMessage: "must be a well-formed email address", code: "Email" }],
    })
    expect(spring).toMatchObject({ kind: ServiceErrorKind.validation, fields: [{ path: "email", code: "Email" }] })
    const problem = httpServiceError(422, {
      title: "Invalid",
      detail: "Name taken",
      "invalid-params": [{ name: "name", reason: "taken" }],
    })
    expect(problem).toMatchObject({ message: "Name taken", fields: [{ path: "name", message: "taken" }] })
    const jsonApi = httpServiceError(422, {
      errors: [{ detail: "is blank", source: { pointer: "/data/attributes/name" } }],
    })
    expect(jsonApi.fields).toEqual([{ path: "name", message: "is blank" }])
  })

  test("a ServiceFailure keeps its error, and problemDetailError reads a response", async () => {
    const failure = new ServiceFailure(httpServiceError(409, { detail: "Changed", current: { id: 1 } }))
    expect(toServiceError(failure)).toBe(failure.error)
    expect(failure.error.current).toEqual({ id: 1 })
    const read = await problemDetailError(new Response(JSON.stringify({ title: "Not found" }), { status: 404 }))
    expect(read.error).toMatchObject({ kind: ServiceErrorKind.notFound, message: "Not found", status: 404 })
  })
})

const denial = (reason: string, code: RefusalKind = RefusalKind.refused) =>
  ({ kind: DecisionKind.denied, code, reason }) as const

const confirmation = (reason: string) =>
  ({
    kind: DecisionKind.needsApproval,
    reason,
    requirements: [{ kind: Oversight.confirm, reason }],
  }) as const

describe("decisions", () => {
  test("an ActionRefusedError is worded in the app's language, keeps its decision and takes a layer's wording", () => {
    const stop = appLocale.resolveWith(() => defineLocale("es", { messages: es }))
    try {
      const refused = new ActionRefusedError(
        "orders.markPaid",
        denial("Tu rol solo puede consultar.", RefusalKind.unavailable),
      )
      expect(refused.message).toBe(
        "orders.markPaid no está disponible: Tu rol solo puede consultar. [unavailable:orders.markPaid]",
      )
      expect(refused.decision).toEqual(denial("Tu rol solo puede consultar.", RefusalKind.unavailable))
      expect(JSON.parse(JSON.stringify(refused))).toEqual({
        action: "orders.markPaid",
        decision: refused.decision,
        message: refused.message,
      })
      expect(new ActionRefusedError("start", denial("")).message).toBe("Se ha rechazado start. [refused:start]")
    } finally {
      stop()
    }
    const own = { ...dataLabelsEn.refusal, unavailable: (action: string, reason: string) => `${action}: ${reason}` }
    expect(new ActionRefusedError("archive", denial("read only.", RefusalKind.unavailable), own).message).toBe(
      "archive: read only [unavailable:archive]",
    )
  })

  test("a declined denial and a confirmation keep the tags Eskais UI reads", () => {
    expect(new ActionRefusedError("refund", denial("not this one", RefusalKind.declined)).message).toBe(
      "refund was refused: not this one. [refused:refund]",
    )
    const waiting = new ActionRefusedError("refund", confirmation("Refunds of 500 € or more need a manager."))
    expect(waiting.message).toBe(
      "refund isn't available: Refunds of 500 € or more need a manager. [unavailable:refund]",
    )
  })

  test("toDecision reads what a can answers, and combine lets a denial win and adds confirmations up", () => {
    expect(toDecision(undefined, "No.")).toEqual({ kind: DecisionKind.allowed })
    expect(toDecision(true, "No.")).toEqual({ kind: DecisionKind.allowed })
    expect(toDecision(false, "No.", "orders.refund:can")).toEqual({ ...denial("No."), rule: "orders.refund:can" })
    expect(toDecision("Closed.", "No.")).toEqual(denial("Closed."))
    expect(toDecision({ allowed: false, reason: "Paid.", key: "orders.paid" }, "No.")).toEqual({
      ...denial("Paid."),
      rule: "orders.paid",
    })
    expect(combine({ kind: DecisionKind.allowed }, denial("No."), confirmation("A."))).toEqual(denial("No."))
    expect(combine(confirmation("A."), confirmation("B."), { kind: DecisionKind.allowed })).toEqual({
      kind: DecisionKind.needsApproval,
      reason: "A.",
      requirements: [
        { kind: Oversight.confirm, reason: "A." },
        { kind: Oversight.confirm, reason: "B." },
      ],
    })
    expect(combine({ kind: DecisionKind.allowed }, { kind: DecisionKind.allowed })).toEqual({
      kind: DecisionKind.allowed,
    })
  })

  test("decisionOf reads an error, its JSON, a body and an agent's failed step alike", () => {
    const refused = new ActionRefusedError("orders.refund", denial("Only paid orders can be refunded."))
    expect(decisionOf(refused)).toBe(refused.decision)
    expect(decisionOf(JSON.parse(JSON.stringify(refused)))).toEqual(refused.decision)
    expect(decisionOf({ decision: denial("Closed.") })).toEqual(denial("Closed."))
    expect(decisionOf({ message: refused.message })).toEqual({
      ...denial("orders.refund was refused: Only paid orders can be refunded."),
      rule: "orders.refund",
    })
    expect(
      decisionOf('Pressed "Refund", and its action failed: refund isn\'t available: busy. [unavailable:refund]'),
    ).toEqual({ ...denial("refund isn't available: busy.", RefusalKind.unavailable), rule: "refund" })
    expect(decisionOf('Needs a person: "Delete it?". Ask them, then try again.')).toMatchObject({
      kind: DecisionKind.needsApproval,
      requirements: [{ kind: Oversight.confirm, reason: "Delete it?" }],
    })
    expect(decisionOf('The person said no to "Delete it?".')).toEqual(denial("Delete it?", RefusalKind.declined))
    expect(decisionOf("No component is labelled Archive.")).toBeUndefined()
    expect(decisionOf(new Error("boom"))).toBeUndefined()
  })
})

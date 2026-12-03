import { describe, expect, test } from "vitest"

import {
  httpServiceError,
  problemDetailError,
  ServiceErrorKind,
  ServiceFailure,
  toServiceError,
} from "../../src/index.ts"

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

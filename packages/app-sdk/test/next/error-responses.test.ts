import { describe, expect, test } from "vitest"

import { ErrorReason, restErrors, ServiceErrorKind } from "../../src/index.ts"
import { springErrors } from "../../src/entry/spring.ts"
import { formPath } from "../../src/errors/formats.ts"
import { restErrorResponse, springErrorResponse } from "../../src/next/server/index.ts"

describe("formPath and the server's preset writers", () => {
  test("form paths", () => {
    expect(formPath("lines[2].quantity")).toBe("lines.2.quantity")
    expect(formPath("/rows/2/sku")).toBe("rows.2.sku")
    expect(formPath("email")).toBe("email")
  })

  test("restErrorResponse and springErrorResponse write what the presets read back", async () => {
    const validation = {
      kind: ServiceErrorKind.validation,
      message: "Validation failed.",
      retryable: false,
      fields: [{ path: "lines.2.quantity", message: "Must be at least 1.", code: "min" }],
    }
    const rest = restErrorResponse(validation)
    expect(rest.status).toBe(422)
    const restBody: unknown = await rest.json()
    expect(restBody).toEqual({
      message: "Validation failed.",
      code: "validation_failed",
      errors: [{ field: "lines.2.quantity", code: "min", message: "Must be at least 1." }],
    })
    expect(restErrors({ status: 422, body: restBody }).fields).toEqual(validation.fields)
    const spring = springErrorResponse(validation, { url: "http://x/api/orders" }, "PurchaseOrder")
    expect(spring.status).toBe(400)
    expect(springErrors({ status: 400, body: await spring.json() }).fields).toEqual([
      { path: "lines.2.quantity", message: "Must be at least 1." },
    ])
    const stale = {
      kind: ServiceErrorKind.conflict,
      message: "Changed.",
      retryable: false,
      status: 412,
      reason: ErrorReason.editConflict,
      current: { id: 1 },
    }
    const restStale = restErrorResponse(stale)
    expect(restStale.status).toBe(409)
    expect(restErrors({ status: 409, body: await restStale.json() })).toMatchObject({
      reason: ErrorReason.editConflict,
      current: { id: 1 },
    })
    const springStaleResponse = springErrorResponse(stale, { url: "http://x/api/products/1" })
    expect(springStaleResponse.status).toBe(412)
    expect(await springStaleResponse.json()).toMatchObject({
      status: 412,
      path: "/api/products/1",
      message: "Changed.",
    })
  })
})

import { describe, expect, test } from "vitest"

import {
  defineErrors,
  ErrorMessage,
  ErrorReason,
  restService,
  ServiceErrorKind,
  ServiceFailure,
} from "../../src/index.ts"
import { readHttpFailure } from "../../src/errors/formats.ts"

const archived = "The coordinator's thread is archived."

describe("a backend that words its refusals for people", () => {
  test("every `{ error }`, `{ message }`, envelope or text body is the server's sentence, with no adapter", () => {
    const errors = defineErrors()
    expect(errors.classify({ status: 409, body: { error: archived } })).toMatchObject({
      kind: ServiceErrorKind.conflict,
      serverMessage: archived,
    })
    expect(errors.classify({ status: 422, body: { message: "Too long." } }).serverMessage).toBe("Too long.")
    expect(errors.classify({ status: 503, body: "Down for maintenance." }).serverMessage).toBe("Down for maintenance.")
    expect(errors.classify({ status: 500, body: undefined }).serverMessage).toBeUndefined()
    expect(errors.classify({ status: 400, body: { error: { message: "From the envelope." } } }).serverMessage).toBe(
      "From the envelope.",
    )
  })

  test("with messageSource server the policy shows the sentence; with the catalog it keeps the reason's words", () => {
    const server = defineErrors({ messageSource: ErrorMessage.server })
    const catalog = defineErrors({ messageSource: ErrorMessage.catalog })
    const thrown = { status: 409, body: { error: archived } }
    expect(server.text(server.classify(thrown))).toBe(archived)
    expect(catalog.text(catalog.classify(thrown))).not.toBe(archived)
    expect(server.classify(thrown).reason).toBe(ErrorReason.conflict)
  })

  test("a run that calls fetch itself throws readHttpFailure's answer and keeps the sentence", async () => {
    const errors = defineErrors({ messageSource: ErrorMessage.server })
    const response = new Response(JSON.stringify({ error: archived }), { status: 409 })
    const thrown: unknown = await readHttpFailure(response)
    expect(errors.text(errors.classify(thrown))).toBe(archived)
  })

  test("a service's failure keeps the sentence", async () => {
    const fetcher = () => Promise.resolve(new Response(JSON.stringify({ error: archived }), { status: 409 }))
    const service = restService<{ id: number }, number>("/api/answers", { fetch: fetcher })
    const failure = await service.get(1, { signal: new AbortController().signal }).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ServiceFailure)
    const errors = defineErrors({ messageSource: ErrorMessage.server })
    expect(errors.text(errors.classify(failure))).toBe(archived)
  })
})

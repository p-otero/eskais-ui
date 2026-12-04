import { problemDetailError } from "@eskais/app-sdk"
import type { z } from "zod"

/** A JSON call to the example's route handlers: a failure throws its problem as a `ServiceError`, `Retry-After` included. */
export async function callJson<Schema extends z.ZodType>(
  schema: Schema,
  url: string,
  init: RequestInit & { signal: AbortSignal },
): Promise<z.infer<Schema>> {
  const response = await fetch(url, init)
  if (!response.ok) throw await problemDetailError(response)
  return schema.parse(response.status === 204 ? undefined : await response.json())
}

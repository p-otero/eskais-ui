import { problemDetailError } from "@eskais/app-sdk"
import type { z } from "zod"

export async function callJson<Schema extends z.ZodType>(
  schema: Schema,
  url: string,
  init: RequestInit & { signal: AbortSignal },
): Promise<z.infer<Schema>> {
  const response = await fetch(url, init)
  if (!response.ok) throw await problemDetailError(response)
  return schema.parse(response.status === 204 ? undefined : await response.json())
}

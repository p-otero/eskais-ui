import { ValueType } from "../core/constants.ts"

const hex = (byte: number) => byte.toString(16).padStart(2, "0")

/** A random idempotency key (a UUID v4), from `crypto.randomUUID` where the page is a secure context. */
export function idempotencyKey(): string {
  if (typeof crypto.randomUUID === ValueType.function) return crypto.randomUUID()
  // Spec: RFC 9562 UUID version 4, for an insecure context where `randomUUID` is missing.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const text = [...bytes].map(hex).join("")
  return `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20)}`
}

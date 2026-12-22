import { ValueType } from "../core/constants.ts"
import { idempotencyKey } from "../errors/idempotency.ts"

const unanswered = new WeakMap<object, Map<string, string>>()
const kept = 32

/**
 * The `idempotencyKey` of a keyed write: the one a call by the same caller with the same target and input kept while it
 * was unanswered or after it failed, else a new one. `answered` forgets it once that call succeeds, so the next one is
 * new. A call that isn't plain data (`print` undefined) always gets a new key.
 */
export function keptKey(owner: object, caller: string, print: string | undefined) {
  const key = idempotencyKey()
  if (print === undefined) return { key, answered: () => undefined }
  const calls = unanswered.get(owner) ?? new Map<string, string>()
  unanswered.set(owner, calls)
  const call = `${caller}\n${print}`
  const known = calls.get(call)
  if (known !== undefined) return { key: known, answered: () => forget(calls, call, known) }
  calls.set(call, key)
  const oldest = calls.size > kept ? calls.keys().next() : undefined
  if (oldest?.done === false) calls.delete(oldest.value)
  return { key, answered: () => forget(calls, call, key) }
}

function forget(calls: Map<string, string>, call: string, key: string) {
  if (calls.get(call) === key) calls.delete(call)
}

function isPlain(value: unknown) {
  if (typeof value !== ValueType.object || value === null || Array.isArray(value)) return true
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/** The call as JSON when every value in it is plain data, else `undefined`. */
export function fingerprint(target: unknown, input: unknown) {
  let plain = true
  try {
    const print = JSON.stringify([target, input], (_key, value: unknown) => {
      plain &&= isPlain(value)
      return value
    })
    return plain ? print : undefined
  } catch {
    return undefined
  }
}

import { isFunction, isString } from "../core/guards.ts"

/** Where an operation is served: a path with its placeholders, and the origin when it isn't the document's. */
export type Place = { path: string; params: readonly string[]; origin?: string | undefined }

const placeholder = /\{([^{}/]+)\}/gu
const encodedPlaceholder = /%7B([^%/]+)%7D/giu
const absolute = /^(https?:\/\/[^/]+)(\/.*)?$/iu

export function placeOf(template: string): Place {
  const [, origin, rest] = absolute.exec(template) ?? [undefined, undefined, template]
  const path = `/${(rest ?? "").replace(encodedPlaceholder, "{$1}").replace(/[?#].*$/su, "")}`
    .replace(/\/{2,}/gu, "/")
    .replace(/(?<=.)\/+$/u, "")
  return {
    path,
    params: [...path.matchAll(placeholder)].map((match) => match[1] ?? ""),
    ...(origin === undefined ? {} : { origin }),
  }
}

const echo = new Proxy<Record<string, string>>({}, { get: (_target, name) => `{${String(name)}}` })

/** A path given as a function, read as a template: called with `value`, or with a record whose every key is itself. */
export function templateOf<Value>(
  given: string | ((value: Value) => string) | undefined,
  fallback: string,
  value: unknown = echo,
): string {
  if (!isFunction(given)) return given ?? fallback
  try {
    const written: unknown = Reflect.apply(given, undefined, [value])
    return isString(written) ? written : fallback
  } catch {
    return fallback
  }
}

/** One record's place: `{id}` where the template has it, else after the base. */
export function recordTemplate(given: string | ((id: never) => string) | undefined, base: string): string {
  if (isFunction(given)) return templateOf(given, `${base}/{id}`, "{id}")
  const root = given ?? base
  return root.includes("{id}") ? root : `${root.replace(/\/$/u, "")}/{id}`
}

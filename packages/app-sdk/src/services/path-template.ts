import { ServiceErrorKind } from "../core/constants.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isBoolean, isNumber, isString } from "../core/guards.ts"

export type FilledPath = { path: string; used: ReadonlySet<string> }

const placeholder = /\{([^{}/]+)\}/gu

export function hasPlaceholders(template: string): boolean {
  return /\{[^{}/]+\}/u.test(template)
}

/** `"/api/projects/{projectId}/tasks"` with `{ projectId: 7 }` is `/api/projects/7/tasks`; a missing value fails. */
export function fillPath(template: string, values: Readonly<Record<string, unknown>>): FilledPath {
  const used = new Set<string>()
  const path = template.replace(placeholder, (_whole, name: string) => {
    const value = values[name]
    if (!(isString(value) || isNumber(value) || isBoolean(value)) || value === "")
      throw new ServiceFailure(
        serviceError(ServiceErrorKind.validation, `The path "${template}" needs a value for "${name}".`),
      )
    used.add(name)
    return encodeURIComponent(String(value))
  })
  return { path, used }
}

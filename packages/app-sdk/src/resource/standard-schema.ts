import { isFunction, isObject, isRecord } from "../core/guards.ts"

export type StandardSchema<Input = unknown, Output = Input> = {
  readonly "~standard": {
    readonly version: 1
    readonly vendor: string
    readonly validate: (value: unknown) => StandardResult<Output> | Promise<StandardResult<Output>>
    readonly types?: { readonly input: Input; readonly output: Output } | undefined
  }
}

export type StandardIssue = {
  readonly message: string
  readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] | undefined
}

export type StandardResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: readonly StandardIssue[] }

export type InferOutput<Schema> = Schema extends StandardSchema<unknown, infer Output> ? Output : never

export function memberOf(value: unknown, key: string): unknown {
  if (!isObject(value) && !isFunction(value)) return undefined
  const member: unknown = Reflect.get(value, key)
  return member
}

export function isStandardSchema(value: unknown): value is StandardSchema {
  return isFunction(memberOf(memberOf(value, "~standard"), "validate"))
}

function pathKey(segment: PropertyKey | { readonly key: PropertyKey }) {
  return String(isRecord(segment) ? segment.key : segment)
}

export function issuePath(issue: StandardIssue) {
  return (issue.path ?? []).map(pathKey).join(".")
}

export async function validate<Output>(
  schema: StandardSchema<unknown, Output>,
  value: unknown,
): Promise<StandardResult<Output>> {
  return schema["~standard"].validate(value)
}

export function isValidationFailure<Output>(
  result: StandardResult<Output>,
): result is { readonly issues: readonly StandardIssue[] } {
  return result.issues !== undefined
}

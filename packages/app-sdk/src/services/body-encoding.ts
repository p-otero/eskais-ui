import { ServiceErrorKind } from "../core/constants.ts"
import { serviceError, type ServiceError } from "../core/errors.ts"
import { isRecord } from "../core/guards.ts"

/**
 * How a create or update body goes: `json`, or `multipart` (`multipart/form-data`) with the record as a JSON part and
 * each `File` or `Blob` value, or list of them, as a part under its field's key: Spring's `@RequestPart` DTO plus
 * `MultipartFile` in one request.
 */
export const BodyEncoding = { json: "json", multipart: "multipart" } as const
export type BodyEncoding = (typeof BodyEncoding)[keyof typeof BodyEncoding]

const isFileValue = (value: unknown): value is Blob => "Blob" in globalThis && value instanceof Blob

/** Where a body holds a `File` or `Blob`, by field path; a list of files counts once, at the list. */
export function filePaths(value: unknown, path = ""): string[] {
  if (isFileValue(value)) return [path]
  if (Array.isArray(value)) {
    const entries: readonly unknown[] = value
    if (entries.some(isFileValue)) return [path]
    return entries.flatMap((entry, index) => filePaths(entry, `${path}.${String(index)}`))
  }
  if (!isRecord(value)) return []
  return Object.entries(value).flatMap(([key, entry]) => filePaths(entry, path === "" ? key : `${path}.${key}`))
}

const fileMessage = (path: string) =>
  `${path} holds a file, which a JSON body can't carry: give the field an \`upload\`, or the service \`body: BodyEncoding.multipart\`.`

/** A validation error on each field that holds a file the body can't carry. */
export function fileRefusal(paths: readonly string[]): ServiceError {
  return serviceError(ServiceErrorKind.validation, paths.map(fileMessage).join(" "), {
    fields: paths.map((path) => ({ path, message: fileMessage(path) })),
  })
}

/**
 * The record as a JSON part named `dataPart`, then each top-level file, or list of files, as parts under its key; the
 * paths of files deeper in the record, which no part can carry, instead.
 */
export function multipartOf(body: unknown, dataPart: string): FormData | string[] {
  const data: Record<string, unknown> = {}
  const files: [string, Blob][] = []
  for (const [key, value] of Object.entries(isRecord(body) ? body : {})) {
    const entries: readonly unknown[] | undefined = Array.isArray(value) ? value : undefined
    if (isFileValue(value)) files.push([key, value])
    else if (entries !== undefined && entries.length > 0 && entries.every(isFileValue))
      for (const file of entries) files.push([key, file])
    else data[key] = value
  }
  const nested = filePaths(data)
  if (nested.length > 0) return nested
  const form = new FormData()
  form.append(dataPart, new Blob([JSON.stringify(isRecord(body) ? data : body)], { type: "application/json" }))
  for (const [key, file] of files) form.append(key, file)
  return form
}

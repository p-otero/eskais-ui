const specifier = /(\bfrom\s*|\bimport\s*\(\s*)(["'])[^"'\n]*\/([^"'/\n]+)\2/gu
const directive = /^["']use client["'];?$/u

/** A line as `shadcn add` and a formatter may leave it: imports by file name, no spaces, semicolons or quote style. */
export function normalizedLine(line: string): string {
  const trimmed = line.trim()
  if (directive.test(trimmed)) return ""
  return trimmed.replace(specifier, '$1"$3"').replaceAll("'", '"').replace(/[\s;]/gu, "")
}

function fnv(text: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash
}

const lineSpace = 36 ** 5

const leadingComment = /^(?:\s*(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/|["']use client["'];?))+/u

/** A file's text as one hash, whatever its formatting and without the comment it opens with, which `shadcn add` drops. */
export function textHash(text: string): string {
  const joined = text.replace(leadingComment, "").split(/\r?\n/u).map(normalizedLine).join("")
  return fnv(joined.replace(/,(?=[)\]}])/gu, "")).toString(36)
}

/** A line's hash in five characters; an empty line has none. */
export function lineHash(line: string): string | undefined {
  const normal = normalizedLine(line).replace(/,$/u, "")
  return normal === "" ? undefined : (fnv(normal) % lineSpace).toString(36).padStart(5, "0")
}

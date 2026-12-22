import type { Edit } from "./migrate-source.ts"

/** A property of an object literal in the source: its key, where it starts and ends, and where its value starts. */
export type Property = { key: string | undefined; start: number; end: number; valueStart: number }

export function propertiesIn(code: string, open: number, close: number): Property[] {
  const properties: Property[] = []
  let from = open + 1
  const push = (to: number) => {
    const text = code.slice(from, to)
    const lead = text.search(/\S/u)
    if (lead === -1) return
    const start = from + lead
    const end = from + text.trimEnd().length
    const keyed = /^([\w$]+|"[^"]*"|\d+)\s*:\s*/u.exec(code.slice(start, end))
    properties.push({ key: keyed?.[1], start, end, valueStart: keyed ? start + keyed[0].length : start })
  }
  let depth = 0
  for (let at = open + 1; at < close; at += 1) {
    const char = code[at]
    if (char === "(" || char === "[" || char === "{") depth += 1
    else if (char === ")" || char === "]" || char === "}") depth -= 1
    else if (char === "," && depth === 0) {
      push(at)
      from = at + 1
    }
  }
  push(close)
  return properties
}

export function removal(properties: readonly Property[], index: number): Edit {
  const property = properties[index]!
  const next = properties[index + 1]
  if (next !== undefined) return { start: property.start, end: next.start, text: "" }
  const previous = properties[index - 1]
  return { start: previous === undefined ? property.start : previous.end, end: property.end, text: "" }
}

export const valueOf = (source: string, property: Property) => source.slice(property.valueStart, property.end).trim()
export const objectAt = (code: string, property: Property) => code[property.valueStart] === "{"

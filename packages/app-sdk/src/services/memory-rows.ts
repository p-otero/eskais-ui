import { JsonFormat, JsonType } from "../core/constants.ts"
import type { SchemaProperty } from "../resource/schema.ts"
import type { Rng } from "./rng.ts"

export type RowGenerators = Partial<Record<string, (rng: Rng, index: number) => unknown>>

const firstNames = [
  "Ana",
  "Luis",
  "Marta",
  "Jorge",
  "Lucía",
  "Pablo",
  "Elena",
  "Diego",
  "Sara",
  "Hugo",
  "Irene",
  "Raúl",
]
const lastNames = ["García", "Martín", "López", "Sánchez", "Pérez", "Gómez", "Ruiz", "Díaz", "Moreno", "Álvarez"]
const companyWords = ["Acme", "Nova", "Atlas", "Cobalto", "Delta", "Faro", "Lince", "Olivo", "Prisma", "Vela", "Zenit"]
const companySuffixes = ["S.L.", "S.A.", "Group", "Labs", "& Co."]
const words = ["alpha", "bravo", "cedar", "dune", "ember", "fjord", "grove", "harbor", "iris", "jade", "kelp", "lumen"]

export const fixedNow = new Date("2026-06-01T09:00:00.000Z")

function ascii(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/gu, "")
    .replace(/[^a-z0-9]/giu, "")
    .toLowerCase()
}

function generateString(property: SchemaProperty, rng: Rng, index: number, now: Date): string {
  const key = property.key.toLowerCase()
  if (property.enum) return rng.pick(property.enum)
  if (property.format === JsonFormat.email)
    return `${ascii(rng.pick(firstNames))}.${ascii(rng.pick(lastNames))}${String(index + 1)}@example.com`
  if (property.format === JsonFormat.dateTime) {
    const back = rng.int(0, 730 * 24 * 60) * 60_000
    return new Date(now.getTime() - back).toISOString()
  }
  if (property.format === JsonFormat.date)
    return new Date(now.getTime() - rng.int(0, 730) * 86_400_000).toISOString().slice(0, 10)
  if (property.format === JsonFormat.time)
    return `${String(rng.int(8, 19)).padStart(2, "0")}:${String(rng.int(0, 3) * 15).padStart(2, "0")}`
  if (property.format === JsonFormat.uuid) return `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`
  if (property.format === JsonFormat.uri || property.format === JsonFormat.url)
    return `https://example.com/${String(index + 1)}`
  if (property.minLength !== undefined && property.minLength === property.maxLength)
    return Array.from({ length: property.minLength }, () => String.fromCodePoint(65 + rng.int(0, 25))).join("")
  if (/(?:number|^code|ref)$/u.test(key)) return `${key.slice(0, 2).toUpperCase()}-${String(10_000 + index + 1)}`
  let text: string
  if (key === "name" || key.endsWith("name"))
    text = rng.bool(0.5)
      ? `${rng.pick(firstNames)} ${rng.pick(lastNames)}`
      : `${rng.pick(companyWords)} ${rng.pick(companyWords)} ${rng.pick(companySuffixes)}`
  else if (/^(?:title|label)$/u.test(key)) text = `${rng.pick(companyWords)} ${rng.pick(words)}`
  else text = Array.from({ length: rng.int(2, 6) }, () => rng.pick(words)).join(" ")
  const max = property.maxLength ?? 200
  const fitted = text.slice(0, max)
  return fitted.length >= (property.minLength ?? 0) ? fitted : fitted.padEnd(property.minLength ?? 0, "x")
}

function generateNumber(property: SchemaProperty, rng: Rng): number {
  const key = property.key.toLowerCase()
  const min = property.minimum ?? 0
  const money = ["total", "price", "amount", "balance", "cost"].some((word) => key.includes(word))
  const max = property.maximum ?? (money ? 5000 : 1000)
  if (property.type === JsonType.integer || !money) return rng.int(Math.ceil(min), Math.floor(max))
  return Math.round((min + rng.next() * (max - min)) * 100) / 100
}

function generateValue(property: SchemaProperty, rng: Rng, index: number, now: Date): unknown {
  const { type, items, properties } = property
  if (type === JsonType.string) return generateString(property, rng, index, now)
  if (type === JsonType.number || type === JsonType.integer) return generateNumber(property, rng)
  if (type === JsonType.boolean) return rng.bool()
  if (type === JsonType.array)
    return items ? Array.from({ length: rng.int(0, 3) }, (_, at) => generateValue(items, rng, index + at, now)) : []
  if (type === JsonType.object) return properties ? generateObject(properties, rng, index, now, {}) : {}
  return property.enum ? rng.pick(property.enum) : undefined
}

export function generateObject(
  properties: readonly SchemaProperty[],
  rng: Rng,
  index: number,
  now: Date,
  generators: RowGenerators | undefined,
): Record<string, unknown> {
  const row: Record<string, unknown> = {}
  for (const property of properties) {
    const own = generators?.[property.key]
    if (own) row[property.key] = own(rng, index)
    else if (property.key === "id") row.id = property.type === JsonType.string ? String(index + 1) : index + 1
    else if (property.required) row[property.key] = generateValue(property, rng, index, now)
  }
  return row
}

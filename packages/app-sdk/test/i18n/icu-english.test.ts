import { readdirSync, readFileSync } from "node:fs"
import { resolve } from "node:path"

import { expect, test } from "vitest"

import { isRecord, isString } from "../../src/core/guards.ts"
import { formatMessage } from "../../src/i18n/format.ts"
import { formatEnglish, isPlainMessage } from "../../src/i18n/plain-message.ts"

const folder = resolve(import.meta.dirname, "..", "..", "src", "i18n")
const parts = readdirSync(folder).filter((name) => /^catalog-en-[\w-]+\.ts$/.test(name))

function messagesOf(value: unknown): string[] {
  if (isString(value)) return [value]
  return isRecord(value) ? Object.values(value).flatMap(messagesOf) : []
}

test.each(parts)("%s brings the ICU formatter with every part that needs it", async (name) => {
  const source = readFileSync(resolve(folder, name), "utf8")
  const exports: unknown = await import(`../../src/i18n/${name.replace(/\.ts$/, "")}.ts`)
  const needing = Object.entries(isRecord(exports) ? exports : {})
    .filter(([key, value]) => source.includes(`export const ${key} =`) && !messagesOf(value).every(isPlainMessage))
    .map(([key]) => key)
  const wrapped = needing.filter((key) =>
    new RegExp(`export const ${key} = /\\* @__PURE__ \\*/ icuEnglish\\(`).test(source),
  )
  expect(wrapped).toEqual(needing)
})

test("a plain message words as ICU MessageFormat does", () => {
  const values = { name: "Ana", count: 1234.5, when: new Date(Date.UTC(2026, 0, 2)), none: undefined, list: [1] }
  for (const message of ["Hello {name}, {count}", "{when}", "It doesn't {none}", "{list} and {missing}"]) {
    expect(isPlainMessage(message)).toBe(true)
    expect(formatEnglish(message, values)).toBe(formatMessage(message, values))
  }
  for (const message of ["{count, plural, one {#} other {#}}", "'{name}'", "it''s", "{ name }"])
    expect(isPlainMessage(message)).toBe(false)
})

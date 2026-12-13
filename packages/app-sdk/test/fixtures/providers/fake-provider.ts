import { readFileSync } from "node:fs"

import { isRecord, isString } from "../../../src/core/guards.ts"

const Mode = { translate: "translate", breaks: "breaks", partial: "partial", audit: "audit", fail: "fail" } as const

type Message = { key: string; text: string; translation: string | undefined }

const mode = process.argv[2] ?? Mode.translate
const parsed: unknown = JSON.parse(readFileSync(0, "utf8"))
const to = isRecord(parsed) && isString(parsed.to) ? parsed.to : "?"
const given: readonly unknown[] = isRecord(parsed) && Array.isArray(parsed.messages) ? parsed.messages : []
const messages: Message[] = given.flatMap((entry) =>
  isRecord(entry) && isString(entry.key) && isString(entry.text)
    ? [{ key: entry.key, text: entry.text, translation: isString(entry.translation) ? entry.translation : undefined }]
    : [],
)

const translated = (message: Message) =>
  mode === Mode.breaks && message.text.includes("{") ? `[${to}] sans argument` : `[${to}] ${message.text}`

if (mode === Mode.fail) {
  process.stderr.write("quota exceeded")
  process.exitCode = 4
} else if (mode === Mode.audit) {
  const suggestions = messages.map((message) => ({
    key: message.key,
    issue: "too formal for a button",
    suggestion: message.text.includes("{") ? "Plus court" : `${message.translation ?? ""}!`,
  }))
  process.stdout.write(JSON.stringify({ suggestions }))
} else {
  const answered = mode === Mode.partial ? messages.slice(1) : messages
  process.stdout.write(
    JSON.stringify({ translations: Object.fromEntries(answered.map((m) => [m.key, translated(m)])) }),
  )
}

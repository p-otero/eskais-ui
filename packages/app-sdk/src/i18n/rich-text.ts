import { isString } from "../core/guards.ts"

/** A message split at its tags: text, or a tag with what it wraps. */
export type RichPart = string | { readonly tag: string; readonly children: readonly RichPart[] }

type OpenTag = { tag: string; children: RichPart[]; source: string }

const escaped = (tag: string) => tag.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")

/**
 * Splits a formatted message at the tags it names: `I accept the <link>terms</link>` with `["link"]` reads
 * `["I accept the ", { tag: "link", children: ["terms"] }]`. Any other `<` stays text, and so does a tag left open,
 * so a value inside the message can't add markup.
 */
export function richParts(text: string, tags: readonly string[]): RichPart[] {
  if (tags.length === 0) return text === "" ? [] : [text]
  const pattern = new RegExp(`<(/?)(${tags.map(escaped).join("|")})>`, "gu")
  const root: RichPart[] = []
  const open: OpenTag[] = []
  const into = () => open.at(-1)?.children ?? root
  let at = 0
  for (const match of text.matchAll(pattern)) {
    const before = text.slice(at, match.index)
    if (before !== "") into().push(before)
    at = match.index + match[0].length
    const tag = match[2] ?? ""
    if (match[1] === "") {
      open.push({ tag, children: [], source: match[0] })
      continue
    }
    const current = open.at(-1)
    if (current?.tag !== tag) {
      into().push(match[0])
      continue
    }
    open.pop()
    into().push({ tag, children: current.children })
  }
  const rest = text.slice(at)
  if (rest !== "") into().push(rest)
  for (let unclosed = open.pop(); unclosed; unclosed = open.pop()) into().push(unclosed.source, ...unclosed.children)
  return root
}

/** The message without its tags: what a screen reader or an agent reads. */
export function plainText(parts: readonly RichPart[]): string {
  return parts.map((part) => (isString(part) ? part : plainText(part.children))).join("")
}

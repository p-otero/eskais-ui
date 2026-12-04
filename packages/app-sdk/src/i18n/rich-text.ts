import { isString } from "../core/guards.ts"

export type RichPart = string | { readonly tag: string; readonly children: readonly RichPart[] }

type OpenTag = { tag: string; children: RichPart[]; source: string }

const escaped = (tag: string) => tag.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")

/** Only the named tags split; any other `<` and an unclosed tag stay text, so a value can't add markup. */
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

export function plainText(parts: readonly RichPart[]): string {
  return parts.map((part) => (isString(part) ? part : plainText(part.children))).join("")
}

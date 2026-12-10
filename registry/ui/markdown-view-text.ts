type ImageSize = { width: number; height?: number }
// Spec: Obsidian writes an image's size in its alt text: `alt|300x200` or `alt|300`.
function sizeInAlt(text: string): { alt: string; size?: ImageSize } {
  const [, alt = "", width, height] = /^(.*?)\|(\d+)(?:x(\d+))?$/.exec(text) ?? []
  if (width === undefined) return { alt: text }
  return { alt: alt.trim(), size: { width: Number(width), ...(height ? { height: Number(height) } : {}) } }
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  copy: "©",
  reg: "®",
  hellip: "…",
  mdash: "—",
  ndash: "–",
}

function decodeEntity(entity: string) {
  const numeric = /^&#(x?)([0-9a-f]+);$/i.exec(entity)
  if (numeric) {
    const code = Number.parseInt(numeric[2] ?? "", numeric[1] ? 16 : 10)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "�"
  }
  return ENTITIES[entity.slice(1, -1)] ?? entity
}

const unescape = (text: string) =>
  text.replace(/\\([!-/:-@[-`{-~])/g, "$1").replace(/&(?:#x?[0-9a-f]+|[a-z][a-z0-9]*);/gi, decodeEntity)

const linkTarget = (raw: string) => unescape(raw.trim().replace(/^<|>$/g, ""))

/** Only these schemes become links; anything else, like `javascript:`, renders as plain text. */
function safeHref(raw: string) {
  const href = linkTarget(raw)
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec([...href].filter((char) => char > " ").join(""))?.[1]?.toLowerCase()
  return !scheme || ["http", "https", "mailto", "tel"].includes(scheme) ? href : undefined
}

const plainLabel = (label: string) =>
  unescape(label.replace(/[*_`~[\]!]/g, ""))
    .replace(/\s+/g, " ")
    .trim()

const normalizeLabel = (label: string) => label.trim().replace(/\s+/g, " ").toLowerCase()
function hash(text: string) {
  let value = 0x811c9dc5
  for (let index = 0; index < text.length; index++) value = Math.imul(value ^ text.charCodeAt(index), 0x01000193)
  return (value >>> 0).toString(36)
}

const PREFIX_STEPS = [4096, 64]

function commonPrefix(a: string, b: string) {
  const max = Math.min(a.length, b.length)
  let start = 0
  // Perf: two slices compare natively, some 30 times faster than a loop over their characters, and a streamed text
  // shares all but its end with the one before.
  for (const step of PREFIX_STEPS) {
    while (start + step <= max && a.slice(start, start + step) === b.slice(start, start + step)) start += step
  }
  while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++
  return start
}

export { commonPrefix, decodeEntity, hash, linkTarget, normalizeLabel, plainLabel, safeHref, sizeInAlt, unescape }
export type { ImageSize }

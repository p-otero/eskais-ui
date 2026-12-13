const namedEntities: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }

const entity = /&(#x[\da-f]+|#\d+|[a-z]+);/giu

function decodeXml(text: string): string {
  if (!text.includes("&")) return text
  return text.replace(entity, (whole, name: string) => {
    if (name.startsWith("#x") || name.startsWith("#X")) return String.fromCodePoint(Number.parseInt(name.slice(2), 16))
    if (name.startsWith("#")) return String.fromCodePoint(Number.parseInt(name.slice(1), 10))
    return namedEntities[name] ?? whole
  })
}

const attribute = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu

function attributesOf(tag: string): Record<string, string> {
  const found: Record<string, string> = {}
  for (const match of tag.matchAll(attribute)) found[match[1]!] = decodeXml(match[2] ?? match[3] ?? "")
  return found
}

type XmlElement = { attributes: Record<string, string>; body: string }

const cache = new Map<string, RegExp>()

function elementPattern(name: string) {
  let pattern = cache.get(name)
  if (!pattern) {
    pattern = new RegExp(
      `<(?:[\\w.-]+:)?${name}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}\\s*>)`,
      "gu",
    )
    cache.set(name, pattern)
  }
  return pattern
}

// Spec: a scan for the flat, generated parts of an Office file, not a parser: an element can't hold its own name.
function elementsOf(xml: string, name: string): XmlElement[] {
  return [...xml.matchAll(elementPattern(name))].map((match) => ({
    attributes: attributesOf(match[1] ?? ""),
    body: match[2] ?? "",
  }))
}

function firstElement(xml: string, name: string): XmlElement | undefined {
  return elementsOf(xml, name)[0]
}

export { attributesOf, decodeXml, elementsOf, firstElement }
export type { XmlElement }

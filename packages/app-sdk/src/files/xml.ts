const namedEntities: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }

const entity = /&(#x[\da-f]+|#\d+|[a-z]+);/giu

/** XML text with its entities and character references decoded. */
export function decodeXml(text: string): string {
  return text.replace(entity, (whole, name: string) => {
    if (name.startsWith("#x") || name.startsWith("#X")) return String.fromCodePoint(Number.parseInt(name.slice(2), 16))
    if (name.startsWith("#")) return String.fromCodePoint(Number.parseInt(name.slice(1), 10))
    return namedEntities[name] ?? whole
  })
}

// Spec: XML 1.0 §2.2 leaves out the C0 controls but tab, line feed and carriage return, and the two noncharacters.
// oxlint-disable-next-line no-control-regex -- these are the control characters XML can't hold, matched to drop them
const notXmlChar = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/gu

/** Text escaped for an XML element or a double-quoted attribute, without the characters XML can't hold. */
export function escapeXml(text: string): string {
  return text
    .replace(notXmlChar, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
}

const attribute = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu

/** The attributes of an opening tag, by name as written (`r:id`), their values decoded. */
export function attributesOf(tag: string): Record<string, string> {
  const found: Record<string, string> = {}
  for (const match of tag.matchAll(attribute)) found[match[1]!] = decodeXml(match[2] ?? match[3] ?? "")
  return found
}

export type XmlElement = { attributes: Record<string, string>; body: string }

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

/**
 * Every `name` element of `xml` with its attributes and inner text, under any namespace prefix (`x:row`). A careful
 * scan for the flat, generated parts of an Office file, not a parser: an element can't hold another of its name.
 */
export function elementsOf(xml: string, name: string): XmlElement[] {
  return [...xml.matchAll(elementPattern(name))].map((match) => ({
    attributes: attributesOf(match[1] ?? ""),
    body: match[2] ?? "",
  }))
}

export function firstElement(xml: string, name: string): XmlElement | undefined {
  return elementsOf(xml, name)[0]
}

/** An element of the markup React writes, read without a DOM so the build can turn pages into Markdown in Node. */
type HtmlElement = { tag: string; attributes: Record<string, string>; children: HtmlNode[] }
type HtmlNode = HtmlElement | string

const voidTags = new Set(["area", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"])
const rawTextTags = new Set(["script", "style", "textarea", "title"])
const decodedTextTags = new Set(["textarea", "title"])

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }

function decode(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith("#x") || name.startsWith("#X")) return String.fromCodePoint(Number.parseInt(name.slice(2), 16))
    if (name.startsWith("#")) return String.fromCodePoint(Number(name.slice(1)))
    return entities[name.toLowerCase()] ?? whole
  })
}

function readAttributes(text: string) {
  const attributes: Record<string, string> = {}
  for (const match of text.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    attributes[match[1]!.toLowerCase()] = decode(match[2] ?? match[3] ?? match[4] ?? "")
  }
  return attributes
}

/** Parses well-formed markup, such as `react-dom/static`'s, into a tree; comments are dropped. */
function parseHtml(html: string): HtmlElement {
  const root: HtmlElement = { tag: "#root", attributes: {}, children: [] }
  const stack = [root]
  let index = 0
  const top = () => stack.at(-1)!
  while (index < html.length) {
    const open = html.indexOf("<", index)
    if (open === -1 || open > index) {
      const end = open === -1 ? html.length : open
      top().children.push(decode(html.slice(index, end)))
      index = end
      continue
    }
    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4)
      index = end === -1 ? html.length : end + 3
      continue
    }
    if (html.startsWith("<!", open)) {
      index = html.indexOf(">", open) + 1
      continue
    }
    const close = html.startsWith("</", open)
    const end = html.indexOf(">", open)
    if (end === -1) break
    const inside = html.slice(open + (close ? 2 : 1), end)
    index = end + 1
    const tag = /^[^\s/>]+/.exec(inside)?.[0].toLowerCase() ?? ""
    if (close) {
      const at = stack.findLastIndex((element) => element.tag === tag)
      if (at > 0) stack.length = at
      continue
    }
    const element: HtmlElement = { tag, attributes: readAttributes(inside.slice(tag.length)), children: [] }
    top().children.push(element)
    if (voidTags.has(tag) || inside.endsWith("/")) continue
    if (rawTextTags.has(tag)) {
      const closing = html.indexOf(`</${tag}`, index)
      const stop = closing === -1 ? html.length : closing
      element.children.push(decodedTextTags.has(tag) ? decode(html.slice(index, stop)) : html.slice(index, stop))
      index = closing === -1 ? html.length : html.indexOf(">", closing) + 1
      continue
    }
    stack.push(element)
  }
  return root
}

const isElement = (node: HtmlNode): node is HtmlElement => typeof node !== "string"

function textOf(node: HtmlNode): string {
  return isElement(node) ? node.children.map(textOf).join("") : node
}

/** The first element, depth first, that `test` accepts. */
function findElement(node: HtmlElement, test: (element: HtmlElement) => boolean): HtmlElement | undefined {
  for (const child of node.children) {
    if (!isElement(child)) continue
    if (test(child)) return child
    const found = findElement(child, test)
    if (found) return found
  }
  return undefined
}

function findAll(node: HtmlElement, test: (element: HtmlElement) => boolean): HtmlElement[] {
  return node.children.filter(isElement).flatMap((child) => (test(child) ? [child] : findAll(child, test)))
}

export { findAll, findElement, isElement, parseHtml, textOf }
export type { HtmlElement, HtmlNode }

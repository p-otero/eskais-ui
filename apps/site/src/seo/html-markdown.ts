import { findAll, findElement, isElement, textOf, type HtmlElement, type HtmlNode } from "./html-tree"
import { blocks, bullets, fence, inlineCode, table } from "./markdown"

const inlineTags = new Set([
  "a",
  "abbr",
  "b",
  "br",
  "cite",
  "code",
  "data",
  "del",
  "em",
  "i",
  "kbd",
  "label",
  "mark",
  "q",
  "s",
  "samp",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "time",
  "u",
  "var",
])

const PLAIN_TEXT = "text"
const CODE_BLOCK_SLOT = "code-block"
const skippedTags = new Set(["button", "canvas", "iframe", "img", "input", "nav", "script", "select", "style", "svg"])
const skippedRoles = new Set(["tablist", "toolbar", "slider", "switch", "progressbar", "dialog", "menu", "status"])
const skippedSlots = new Set(["preview", "code-block-header", "code-line-number"])

function skipped({ tag, attributes }: HtmlElement) {
  return (
    skippedTags.has(tag) ||
    "hidden" in attributes ||
    "data-md-skip" in attributes ||
    "data-agent-hidden" in attributes ||
    attributes["aria-hidden"] === "true" ||
    skippedRoles.has(attributes.role ?? "") ||
    skippedSlots.has(attributes["data-slot"] ?? "") ||
    (attributes.class ?? "").split(/\s+/).includes("sr-only")
  )
}

const hasBlock = (element: HtmlElement): boolean =>
  element.children.some(
    (child) => isElement(child) && !skipped(child) && (!inlineTags.has(child.tag) || hasBlock(child)),
  )

type Options = {
  origin: string
  /** A site path's own Markdown, when it has one: links then lead an agent to more Markdown. */
  markdownOf?: (path: string) => string | undefined
}

function absolute(href: string, { origin, markdownOf }: Options) {
  if (href.startsWith("/") && !href.startsWith("//")) {
    const [path = "", hash] = href.split("#")
    const markdown = markdownOf?.(path)
    return markdown ? `${origin}${markdown}${hash ? `#${hash}` : ""}` : `${origin}${href}`
  }
  return /^(?:https?:|mailto:)/.test(href) ? href : undefined
}

const squash = (text: string) => text.replace(/\s+/g, " ")

function inline(node: HtmlNode, options: Options): string {
  if (!isElement(node)) return squash(node)
  if (skipped(node)) return ""
  const inner = () => node.children.map((child) => inline(child, options)).join("")
  switch (node.tag) {
    case "br":
      return "\n"
    case "code":
    case "kbd":
    case "samp":
      return inlineCode(squash(textOf(node)).trim())
    case "strong":
    case "b": {
      const text = inner().trim()
      return text ? `**${text}**` : ""
    }
    case "em":
    case "i": {
      const text = inner().trim()
      return text ? `_${text}_` : ""
    }
    case "a": {
      const text = inner().trim()
      const href = absolute(node.attributes.href ?? "", options)
      return href && text ? `[${text}](${href})` : text
    }
    default:
      return inner()
  }
}

const tidy = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .trim()

function codeBlock(element: HtmlElement) {
  const lines = findAll(element, (child) => child.attributes["data-slot"] === "code-line-content")
  const code =
    lines.length > 0
      ? lines.map((line) => textOf(line).replace(/\n$/, "")).join("\n")
      : textOf(findElement(element, (child) => child.tag === "pre") ?? element)
  const header = findElement(element, (child) => child.attributes["data-slot"] === "code-block-header")
  const name = header && findElement(header, (child) => child.tag === "span")
  const title = name ? squash(textOf(name)).trim() : ""
  const language = element.attributes["data-language"] ?? ""
  return blocks(
    title && /\.\w+$/.test(title) ? `${inlineCode(title)}:` : undefined,
    fence(code, language === PLAIN_TEXT ? "" : language),
  )
}

function tableBlock(element: HtmlElement, options: Options) {
  const rows = findAll(element, (child) => child.tag === "tr").map((row) =>
    row.children
      .filter((cell): cell is HtmlElement => isElement(cell) && (cell.tag === "td" || cell.tag === "th"))
      .map((cell) => tidy(cell.children.map((child) => inline(child, options)).join(" ")).replace(/\n/g, " ")),
  )
  const [head, ...body] = rows
  return head ? table(head, body) : ""
}

function listBlock(element: HtmlElement, options: Options) {
  const items = element.children.filter((child): child is HtmlElement => isElement(child) && child.tag === "li")
  const texts = items.map((item) => children(item, options).join("\n"))
  if (element.tag === "ul") return bullets(texts)
  return texts.map((text, index) => `${String(index + 1)}. ${text.replace(/\n/g, "\n   ")}`).join("\n")
}

function block(element: HtmlElement, options: Options): string[] {
  if (skipped(element)) return []
  if (element.attributes["data-slot"] === CODE_BLOCK_SLOT) return [codeBlock(element)]
  const heading = /^h([1-6])$/.exec(element.tag)
  if (heading) {
    const text = tidy(inline(element, options))
    return text ? [`${"#".repeat(Number(heading[1]))} ${text.replace(/\n/g, " ")}`] : []
  }
  switch (element.tag) {
    case "pre":
      return [fence(textOf(element))]
    case "table":
      return [tableBlock(element, options)]
    case "ul":
    case "ol":
      return [listBlock(element, options)]
    case "hr":
      return ["---"]
    case "blockquote":
      return [
        children(element, options)
          .join("\n\n")
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n"),
      ]
    default:
      return children(element, options)
  }
}

function children(element: HtmlElement, options: Options): string[] {
  const out: string[] = []
  let run = ""
  const flush = () => {
    const text = tidy(run)
    if (text) out.push(text)
    run = ""
  }
  for (const child of element.children) {
    if (isElement(child) && !skipped(child) && (!inlineTags.has(child.tag) || hasBlock(child))) {
      flush()
      out.push(...block(child, options))
    } else {
      run += inline(child, options)
    }
  }
  flush()
  return out.filter((part) => part.trim() !== "")
}

/** A rendered page's content as Markdown: headings, prose, lists, tables and code; controls and live demos left out. */
function htmlToMarkdown(element: HtmlElement, options: Options) {
  return blocks(...children(element, options))
}

export { htmlToMarkdown }

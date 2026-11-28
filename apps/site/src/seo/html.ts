import { themeColors } from "../site"
import { managed, pageHead, type HeadTag } from "./head"

const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")

function tagHtml({ tag, attributes, text }: HeadTag) {
  const list = Object.entries(attributes)
    .map(([name, value]) => ` ${name}="${escapeHtml(value)}"`)
    .join("")
  const open = `<${tag}${list} ${managed}>`
  return tag === "script" ? `${open}${text ?? ""}</script>` : open
}

const themeColorHtml = Object.entries(themeColors).map(
  ([scheme, color]) => `<meta name="theme-color" media="(prefers-color-scheme: ${scheme})" content="${color}">`,
)

/** The page's title, meta, link and JSON-LD tags as HTML for its `<head>`. */
function headHtml(path: string) {
  const { title, tags } = pageHead(path)
  return [`<title>${escapeHtml(title)}</title>`, ...tags.map(tagHtml), ...themeColorHtml].join("\n    ")
}

export { escapeHtml, headHtml }

import { managed, pageHead, type HeadTag } from "./head"

function elementFor({ tag, attributes, text }: HeadTag) {
  const element = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
  element.setAttribute(managed, "")
  if (text !== undefined) element.textContent = text
  return element
}

/** Replaces the tags the build wrote for the first page with the ones of the page at `path`. */
function applyHead(path: string) {
  const { title, tags } = pageHead(path)
  document.title = title
  for (const element of document.head.querySelectorAll(`[${managed}]`)) element.remove()
  document.head.append(...tags.map(elementFor))
}

export { applyHead }

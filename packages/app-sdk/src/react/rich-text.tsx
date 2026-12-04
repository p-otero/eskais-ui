import { cloneElement, createElement, Fragment, type ReactElement, type ReactNode } from "react"

import { isString } from "../core/guards.ts"
import { richParts, type RichPart } from "../i18n/rich-text.ts"

export type RichTextProps = {
  /** A formatted message with tags: `I accept the <link>terms</link>`. */
  text: string
  /** The element each tag becomes, with what it wraps as its children: `{ link: <a href="/terms" /> }`. */
  tags: Readonly<Record<string, ReactElement<{ children?: ReactNode }>>>
}

function rendered(part: RichPart, tags: RichTextProps["tags"]): ReactNode {
  if (isString(part)) return part
  const element = tags[part.tag]
  const children = part.children.map((child) => rendered(child, tags))
  return element ? cloneElement(element, undefined, ...children) : createElement(Fragment, null, ...children)
}

/**
 * A message whose tags render as elements, so a link sits inside the sentence each language words, never glued on
 * by concatenation. Only the tags in `tags` count; any other `<` stays text.
 */
export function RichText({ text, tags }: RichTextProps) {
  return createElement(Fragment, null, ...richParts(text, Object.keys(tags)).map((part) => rendered(part, tags)))
}

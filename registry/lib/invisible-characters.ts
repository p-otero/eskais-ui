/** A run of text as written, or one character that would not show, with its code point. */
/** A run of text as written, or one character that would not show. */
export const TextSegmentKind = {
  text: "text",
  hidden: "hidden",
} as const
export type TextSegmentKind = (typeof TextSegmentKind)[keyof typeof TextSegmentKind]

type TextSegment =
  | { kind: typeof TextSegmentKind.text; text: string }
  | { kind: typeof TextSegmentKind.hidden; text: string; codePoint: string }

// Security: controls, format characters (bidi overrides and isolates, zero-width joiners, the BOM), line and paragraph
// separators, lone surrogates, noncharacters, every default-ignorable code point (variation selectors, tags, fillers)
// and the spaces that look like an ordinary space or like nothing. Tab and line feed keep their meaning.
const hiddenCharacter =
  /(?![\t\n])[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}   -   ⠀　ㅤﾠ﷐-﷯￾￿]|[\uD800-\uDFFF]/gu

const rightToLeftRun = /[֐-ࣿיִ-﷿ﹰ-﻿\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]+/gu

/** `U+202E`, `U+1F600`: how a hidden character is drawn. */
function codePointName(character: string) {
  const code = character.codePointAt(0) ?? 0
  return `U+${code.toString(16).toUpperCase().padStart(4, "0")}`
}

/** Splits text into what shows as written and the characters that would hide, reorder or pass for a space. */
function visibleSegments(text: string): TextSegment[] {
  const segments: TextSegment[] = []
  let from = 0
  for (const match of text.matchAll(hiddenCharacter)) {
    if (match.index > from) segments.push({ kind: "text", text: text.slice(from, match.index) })
    segments.push({ kind: TextSegmentKind.hidden, text: match[0], codePoint: codePointName(match[0]) })
    from = match.index + match[0].length
  }
  if (from < text.length) segments.push({ kind: "text", text: text.slice(from) })
  return segments
}

/** Whether the text holds a character `visibleSegments` would draw. */
function hasHiddenCharacters(text: string) {
  hiddenCharacter.lastIndex = 0
  const found = hiddenCharacter.test(text)
  hiddenCharacter.lastIndex = 0
  return found
}

/** Splits visible text into runs of right-to-left script and the rest, so each run can be isolated in place. */
function directionRuns(text: string): { text: string; rtl: boolean }[] {
  const runs: { text: string; rtl: boolean }[] = []
  let from = 0
  for (const match of text.matchAll(rightToLeftRun)) {
    if (match.index > from) runs.push({ text: text.slice(from, match.index), rtl: false })
    runs.push({ text: match[0], rtl: true })
    from = match.index + match[0].length
  }
  if (from < text.length) runs.push({ text: text.slice(from), rtl: false })
  return runs
}

export { codePointName, directionRuns, hasHiddenCharacters, visibleSegments }
export type { TextSegment }

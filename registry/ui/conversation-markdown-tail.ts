const FENCE = /^ {0,3}(`{3,}|~{3,})/
const MARKER_ONLY = /^ {0,3}(?:[-*+]|\d{1,9}[.)]?|#{1,6}|>|=+|-+|`{1,2}|~{1,2}|\[[ xX]?\]?)?[ \t]*$/
const TABLE_ROW = /^ {0,3}\|/
const DELIMITER_SO_FAR = /^ {0,3}\|?[\s:|-]*$/
const HTML_START = /^ {0,3}<[a-zA-Z/!?]/
const UNFINISHED_ENTITY = /&#?[a-zA-Z0-9]{0,10}$/

type FenceState = { open: string | null }

function fenceAt(text: string, end: number): FenceState {
  let open: string | null = null
  let lineStart = 0
  while (lineStart < end) {
    const newline = text.indexOf("\n", lineStart)
    const lineEnd = newline < 0 || newline > end ? end : newline
    const marks = FENCE.exec(text.slice(lineStart, lineEnd))?.[1]
    if (marks) {
      if (open === null) open = marks
      else if (marks[0] === open[0] && marks.length >= open.length && text.slice(lineStart, lineEnd).trim() === marks)
        open = null
    }
    if (newline < 0 || newline >= end) break
    lineStart = newline + 1
  }
  return { open }
}

function closeOpenInlineMarks(paragraph: string) {
  const stack: string[] = []
  let code = false
  let index = 0
  let cut = paragraph.length
  while (index < paragraph.length) {
    const char = paragraph[index]!
    if (char === "\\") {
      index += 2
      continue
    }
    if (char === "`") {
      code = !code
      index += 1
      continue
    }
    if (code || (char !== "*" && char !== "_" && char !== "~")) {
      index += 1
      continue
    }
    let run = 1
    while (paragraph[index + run] === char) run += 1
    const marker = char.repeat(Math.min(run, char === "~" ? 2 : 3))
    const before = paragraph[index - 1] ?? " "
    const after = paragraph[index + run]
    if (after === undefined) {
      if (stack.at(-1) === marker) stack.pop()
      else cut = index
      break
    }
    if (char === "~" && run < 2) {
      index += run
      continue
    }
    if (stack.at(-1) === marker && !/\s/.test(before)) stack.pop()
    else if (!/\s/.test(after) && (char !== "_" || !/[\p{L}\p{N}]/u.test(before))) stack.push(marker)
    index += run
  }
  let text = paragraph.slice(0, cut)
  if (code) return `${text}\``
  if (stack.length > 0) text = text.trimEnd()
  return text + stack.toReversed().join("")
}

function unfinishedLinkStart(line: string) {
  let code = false
  let open = -1
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (char === "\\") {
      index += 1
    } else if (char === "`") {
      code = !code
    } else if (!code && char === "[") {
      if (open < 0) open = line[index - 1] === "!" ? index - 1 : index
    } else if (!code && char === "]" && open >= 0) {
      if (line[index + 1] === undefined) return open
      if (line[index + 1] !== "(") {
        open = -1
        continue
      }
      const close = line.indexOf(")", index + 2)
      if (close < 0) return open
      index = close
      open = -1
    }
  }
  return code ? -1 : open
}

/**
 * The part of a streamed reply that is safe to show: what Markdown would change its mind about when the next token
 * lands waits, and an emphasis or code span still open is closed for now. Nothing shown is taken back, so blocks
 * don't flicker between a paragraph and a list, a table, a heading or a code block.
 */
function settledMarkdown(text: string) {
  const lastBreak = text.lastIndexOf("\n")
  const lineStart = lastBreak + 1
  const line = text.slice(lineStart)
  const fence = fenceAt(text, lineStart)
  if (fence.open !== null) {
    const closing = FENCE.test(line) || /^ {0,3}[`~]{1,2}$/.test(line)
    return closing ? text.slice(0, lineStart) : text
  }
  if (FENCE.test(line)) return text.slice(0, lineStart)
  const previousStart = text.lastIndexOf("\n", lastBreak - 1) + 1
  const previous = lastBreak < 0 ? "" : text.slice(previousStart, lastBreak)
  const beforePrevious =
    previousStart === 0 ? "" : text.slice(text.lastIndexOf("\n", previousStart - 2) + 1, previousStart - 1)
  const headerWaiting = TABLE_ROW.test(previous) && !TABLE_ROW.test(beforePrevious) && DELIMITER_SO_FAR.test(line)
  if (headerWaiting) return text.slice(0, previousStart)
  if (MARKER_ONLY.test(line) || TABLE_ROW.test(line) || (HTML_START.test(line) && !line.includes(">"))) {
    return text.slice(0, lineStart)
  }
  let shown = line
  const link = unfinishedLinkStart(shown)
  if (link >= 0) shown = shown.slice(0, link)
  shown = shown.replace(UNFINISHED_ENTITY, "").replace(/\\$/, "")
  const paragraphStart = text.lastIndexOf("\n\n", lineStart) + 1
  const paragraph = text.slice(paragraphStart, lineStart) + shown
  return text.slice(0, paragraphStart) + closeOpenInlineMarks(paragraph)
}

export { settledMarkdown }

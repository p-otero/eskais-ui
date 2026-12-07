import type { SheetBook, SheetGrid } from "@/lib/sheet-types"

const delimiters: readonly string[] = [",", ";", "	", "|"]

const SAMPLE_LINES = 20

/** Counts each delimiter outside quotes over the first lines, and takes the one that splits them most evenly. */
function delimiterOf(text: string): string {
  const counts = delimiters.map(() => [0])
  let quoted = false
  let line = 0
  for (let index = 0; index < text.length && line < SAMPLE_LINES; index += 1) {
    const char = text[index]!
    if (char === '"') quoted = !quoted
    else if (quoted) continue
    else if (char === "\n") {
      line += 1
      for (const perLine of counts) perLine.push(0)
    } else {
      const which = delimiters.indexOf(char)
      if (which !== -1) counts[which]![line]! += 1
    }
  }
  let best: string = delimiters[0]!
  let bestScore = 0
  delimiters.forEach((delimiter, which) => {
    const perLine = counts[which]!.filter((count, index) => index < line || count > 0)
    const first = perLine[0] ?? 0
    if (first === 0) return
    const steady = perLine.filter((count) => count === first).length
    const score = first * steady
    if (score > bestScore) {
      best = delimiter
      bestScore = score
    }
  })
  return best
}

/**
 * RFC 4180 text: quoted cells with `""` for a quote and line breaks inside, CRLF, LF or CR, a byte order mark. The
 * delimiter defaults to the comma, semicolon, tab or pipe that splits the first lines most evenly. Blank lines stay,
 * so row numbers match the file's.
 */
function parseCsv(input: string, delimiter: string = delimiterOf(input)): SheetGrid {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let quoted = false
  let columns = 0
  const endRow = () => {
    row.push(cell)
    cell = ""
    if (row.length > columns) columns = row.length
    rows.push(row)
    row = []
  }
  const { length } = text
  let index = 0
  while (index < length) {
    const char = text[index]!
    if (quoted) {
      const close = text.indexOf('"', index)
      if (close === -1) {
        cell += text.slice(index)
        index = length
        break
      }
      cell += text.slice(index, close)
      if (text[close + 1] === '"') {
        cell += '"'
        index = close + 2
      } else {
        quoted = false
        index = close + 1
      }
      continue
    }
    if (char === '"' && cell === "") {
      quoted = true
      index += 1
    } else if (char === delimiter) {
      row.push(cell)
      cell = ""
      index += 1
    } else if (char === "\n" || char === "\r") {
      endRow()
      index += char === "\r" && text[index + 1] === "\n" ? 2 : 1
    } else {
      let end = index + 1
      while (end < length) {
        const next = text[end]!
        if (next === delimiter || next === "\n" || next === "\r" || next === '"') break
        end += 1
      }
      cell += text.slice(index, end)
      index = end
    }
  }
  if (cell !== "" || row.length > 0) endRow()
  return { rows, columns }
}

// Spec: a CSV names no encoding. UTF-8 is tried first; bytes that aren't UTF-8 are read as Windows-1252, which
// spreadsheet apps write on Windows.
function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder("windows-1252").decode(bytes)
  }
}

function readCsvBook(bytes: Uint8Array, delimiter?: string): SheetBook {
  const grid = parseCsv(decodeText(bytes), delimiter)
  return { sheets: [""], grid: () => grid }
}

export { decodeText, delimiterOf, parseCsv, readCsvBook }

/** A CSV file read: its header row and the rows under it, each as text cells. */
export type CsvTable = { header: string[]; rows: string[][] }

const delimiters = [",", ";", "\t"] as const

function delimiterOf(text: string) {
  const line = text.slice(0, text.search(/\r?\n|$/u))
  let best: string = delimiters[0]
  let most = -1
  for (const candidate of delimiters) {
    const found = line.split(candidate).length - 1
    if (found > most) {
      best = candidate
      most = found
    }
  }
  return best
}

/**
 * Reads CSV (RFC 4180): quoted cells with `""` for a quote and line breaks inside, CRLF or LF, a byte order mark,
 * and the delimiter the first line uses most (a comma, the semicolon spreadsheets write in many locales, or a tab).
 * Blank lines are skipped.
 */
export function parseCsv(input: string, delimiter: string = delimiterOf(input)): CsvTable {
  const text = input.startsWith("﻿") ? input.slice(1) : input
  const records: string[][] = []
  let record: string[] = []
  let cell = ""
  let quoted = false
  let index = 0
  const endCell = () => {
    record.push(cell)
    cell = ""
  }
  const endRecord = () => {
    endCell()
    if (record.length > 1 || record[0] !== "") records.push(record)
    record = []
  }
  while (index < text.length) {
    const char = text[index]!
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"'
        index += 2
        continue
      }
      if (char === '"') quoted = false
      else cell += char
      index += 1
      continue
    }
    if (char === '"' && cell === "") quoted = true
    else if (char === delimiter) endCell()
    else if (char === "\n") endRecord()
    else if (char === "\r") {
      if (text[index + 1] !== "\n") endRecord()
    } else cell += char
    index += 1
  }
  if (cell !== "" || record.length > 0) endRecord()
  const [header = [], ...rows] = records
  return { header: header.map((name) => name.trim()), rows }
}

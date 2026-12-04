import { isNumber } from "../core/guards.ts"
import { decodeXml, elementsOf, firstElement } from "../files/xml.ts"
import { FileReadError } from "../files/bytes.ts"
import { readZip } from "../files/zip.ts"
import type { CsvTable } from "./csv-parse.ts"

/** A workbook read: its sheets' names in order, and any sheet as a table of text cells. */
export type XlsxBook = {
  readonly sheets: readonly string[]
  /** A sheet by name or position; the first by default. */
  table(sheet?: string | number): CsvTable
}

const CellType = {
  shared: "s",
  inline: "inlineStr",
  formula: "str",
  boolean: "b",
  error: "e",
  date: "d",
} as const

const relationshipsNs = /(^|:)id$/u

// Spec: ECMA-376 Part 1 §18.8.30, the built-in number formats that show a date or a time.
const builtInDates = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47])
const builtInDays = new Set([14, 15, 16, 17, 27, 28, 29, 30, 31, 34, 35, 36])

const dayMs = 86_400_000
// Spec: in the 1900 date system day 1 is 1900-01-01 and day 60 the 29 February 1900 Lotus counted, which never
// was; from day 61 serials count from 1899-12-30. The 1904 system counts from 1904-01-01, day 0.
const epoch1900 = Date.UTC(1899, 11, 30)
const epoch1900Early = Date.UTC(1899, 11, 31)
const epoch1904 = Date.UTC(1904, 0, 1)
const lotusLeapDay = 60

export const DateShape = { day: "day", time: "time" } as const
export type DateShape = (typeof DateShape)[keyof typeof DateShape]

function isDateFormat(code: string) {
  const bare = code.replaceAll(/"[^"]*"|\[[^\]]*\]|\\./gu, "")
  return /[dmyhs]/iu.test(bare)
}

function showsTime(code: string) {
  return /[hs]/iu.test(code.replaceAll(/"[^"]*"|\[[^\]]*\]|\\./gu, ""))
}

function dateShapes(styles: string | undefined): (DateShape | undefined)[] {
  if (styles === undefined) return []
  const custom = new Map(
    elementsOf(styles, "numFmt").map((format) => [
      Number(format.attributes.numFmtId),
      format.attributes.formatCode ?? "",
    ]),
  )
  const xfs = firstElement(styles, "cellXfs")
  if (!xfs) return []
  return elementsOf(xfs.body, "xf").map((xf) => {
    const id = Number(xf.attributes.numFmtId ?? 0)
    const code = custom.get(id)
    if (code !== undefined) return isDateFormat(code) ? (showsTime(code) ? DateShape.time : DateShape.day) : undefined
    if (!builtInDates.has(id)) return undefined
    return builtInDays.has(id) ? DateShape.day : DateShape.time
  })
}

/**
 * An Excel serial date as the text a field reads: `2026-03-05` for a day, and for a time the ISO instant of that
 * wall-clock time here, since a workbook keeps no time zone.
 */
export function serialDate(serial: number, shape: DateShape, date1904 = false): string {
  const base = date1904 ? epoch1904 : serial < lotusLeapDay ? epoch1900Early : epoch1900
  const wall = new Date(base + Math.round(serial * dayMs))
  if (shape === DateShape.day && wall.getTime() % dayMs === 0) return wall.toISOString().slice(0, 10)
  const here = new Date(
    wall.getUTCFullYear(),
    wall.getUTCMonth(),
    wall.getUTCDate(),
    wall.getUTCHours(),
    wall.getUTCMinutes(),
    wall.getUTCSeconds(),
    wall.getUTCMilliseconds(),
  )
  return here.toISOString()
}

// Spec: ECMA-376 Part 1 §22.9.2.19 ST_Xstring, characters XML can't hold written as `_xHHHH_`.
const escapedChar = /_x([\da-f]{4})_/giu

function runText(body: string) {
  const plain = body.replaceAll(/<(?:[\w.-]+:)?rPh\b[\s\S]*?<\/(?:[\w.-]+:)?rPh>/gu, "")
  return elementsOf(plain, "t")
    .map((run) => decodeXml(run.body).replace(escapedChar, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16))))
    .join("")
}

function columnIndex(reference: string | undefined) {
  const letters = /^[A-Z]+/iu.exec(reference ?? "")?.[0]
  if (letters === undefined) return undefined
  let index = 0
  for (const letter of letters.toUpperCase()) index = index * 26 + (letter.charCodeAt(0) - 64)
  return index - 1
}

function partPath(from: string, target: string) {
  if (target.startsWith("/")) return target.slice(1)
  const folder = from.includes("/") ? from.slice(0, from.lastIndexOf("/") + 1) : ""
  const parts: string[] = []
  for (const part of `${folder}${target}`.split("/")) {
    if (part === "..") parts.pop()
    else if (part !== "." && part !== "") parts.push(part)
  }
  return parts.join("/")
}

function relsPath(part: string) {
  const slash = part.lastIndexOf("/")
  return `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`
}

function targets(rels: string | undefined) {
  return new Map(
    elementsOf(rels ?? "", "Relationship").map((relation) => [
      relation.attributes.Id ?? "",
      { target: relation.attributes.Target ?? "", type: relation.attributes.Type ?? "" },
    ]),
  )
}

function sheetRelationId(attributes: Record<string, string>) {
  const key = Object.keys(attributes).find((name) => name !== "sheetId" && relationshipsNs.test(name))
  return key === undefined ? undefined : attributes[key]
}

type SheetCells = { shared: readonly string[]; shapes: readonly (DateShape | undefined)[]; date1904: boolean }

function cellText(attributes: Record<string, string>, body: string, cells: SheetCells): string {
  const type = attributes.t
  const raw = firstElement(body, "v")?.body
  const value = raw === undefined ? undefined : decodeXml(raw)
  switch (type) {
    case CellType.shared:
      return cells.shared[Number(value)] ?? ""
    case CellType.inline:
      return runText(firstElement(body, "is")?.body ?? "")
    case CellType.boolean:
      return value === "1" ? "true" : value === "0" ? "false" : (value ?? "")
    case CellType.formula:
    case CellType.error:
    case CellType.date:
      return value ?? ""
    default: {
      if (value === undefined || value === "") return ""
      const number = Number(value)
      if (Number.isNaN(number)) return value
      const shape = cells.shapes[Number(attributes.s ?? 0)]
      return shape === undefined ? String(number) : serialDate(number, shape, cells.date1904)
    }
  }
}

function sheetTable(xml: string, cells: SheetCells): CsvTable {
  const grid: string[][] = []
  const data = firstElement(xml, "sheetData")?.body ?? ""
  for (const row of elementsOf(data, "row")) {
    const line: string[] = []
    let next = 0
    for (const cell of elementsOf(row.body, "c")) {
      const index = columnIndex(cell.attributes.r) ?? next
      line[index] = cellText(cell.attributes, cell.body, cells)
      next = index + 1
    }
    const filled = Array.from(line, (text) => text ?? "")
    if (filled.some((text) => text.trim() !== "")) grid.push(filled)
  }
  const [header = [], ...rows] = grid
  const width = header.reduce((last, text, index) => (text.trim() === "" ? last : index + 1), 0)
  return {
    header: header.slice(0, width).map((name) => name.trim()),
    rows: rows.map((row) => Array.from({ length: Math.max(width, row.length) }, (_, index) => row[index] ?? "")),
  }
}

const decoder = new TextDecoder()

/**
 * Reads an `.xlsx` workbook with the platform only: its zip with `DecompressionStream`, its XML with a careful scan.
 * Cells come as text, as a CSV's would: shared and inline strings, numbers, booleans (`true`, `false`), and dates in
 * the 1900 or 1904 system as `2026-03-05` or an ISO instant. The first non-empty row is the header.
 */
export async function readXlsx(input: Uint8Array<ArrayBuffer>): Promise<XlsxBook> {
  const files = await readZip(input, (name) => name.endsWith(".xml") || name.endsWith(".rels"))
  const text = (path: string) => {
    const bytes = files.get(path)
    return bytes === undefined ? undefined : decoder.decode(bytes)
  }
  const root = [...targets(text("_rels/.rels")).values()].find((relation) => relation.type.endsWith("/officeDocument"))
  const workbookPath = root ? partPath("", root.target) : "xl/workbook.xml"
  const workbook = text(workbookPath)
  if (workbook === undefined) throw new FileReadError("it isn't an Excel workbook")
  const relations = targets(text(relsPath(workbookPath)))
  const related = (kind: string) => {
    const found = [...relations.values()].find((relation) => relation.type.endsWith(`/${kind}`))
    return found ? text(partPath(workbookPath, found.target)) : undefined
  }
  const properties = firstElement(workbook, "workbookPr")?.attributes
  const cells: SheetCells = {
    shared: elementsOf(related("sharedStrings") ?? "", "si").map((item) => runText(item.body)),
    shapes: dateShapes(related("styles")),
    date1904: properties?.date1904 === "1" || properties?.date1904 === "true",
  }
  const sheets = elementsOf(firstElement(workbook, "sheets")?.body ?? "", "sheet").map((sheet) => {
    const id = sheetRelationId(sheet.attributes)
    const target = id === undefined ? undefined : relations.get(id)?.target
    return {
      name: sheet.attributes.name ?? "",
      path: target === undefined ? undefined : partPath(workbookPath, target),
    }
  })
  return {
    sheets: sheets.map((sheet) => sheet.name),
    table(which = 0) {
      const sheet = isNumber(which) ? sheets[which] : sheets.find((entry) => entry.name === which)
      const xml = sheet?.path === undefined ? undefined : text(sheet.path)
      if (xml === undefined) throw new FileReadError(`it has no sheet ${String(which)}`)
      return sheetTable(xml, cells)
    },
  }
}

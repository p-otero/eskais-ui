import { dateShapeOf, serialDate, type DateShape } from "@/lib/sheet-dates"
import { SheetReadError, type SheetBook, type SheetGrid } from "@/lib/sheet-types"
import { decodeXml, elementsOf, firstElement } from "@/lib/sheet-xml"
import { readZip, type Bytes } from "@/lib/sheet-zip"

type Cells = { shared: readonly string[]; shapes: readonly (DateShape | undefined)[]; date1904: boolean }

// Spec: ECMA-376 Part 1 §22.9.2.19 ST_Xstring, characters XML can't hold written as `_xHHHH_`.
const escapedChar = /_x([\da-f]{4})_/giu
const phonetic = /<(?:[\w.-]+:)?rPh\b[\s\S]*?<\/(?:[\w.-]+:)?rPh>/gu

function runText(body: string) {
  return elementsOf(body.replace(phonetic, ""), "t")
    .map((run) => decodeXml(run.body).replace(escapedChar, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16))))
    .join("")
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
    return dateShapeOf(id, custom.get(id))
  })
}

function columnIndex(reference: string) {
  let index = 0
  for (let at = 0; at < reference.length; at += 1) {
    const code = reference.charCodeAt(at) & ~32
    if (code < 65 || code > 90) break
    index = index * 26 + (code - 64)
  }
  return index - 1
}

const rowPattern = /<(?:[\w.-]+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w.-]+:)?row\s*>)/gu
const cellPattern = /<(?:[\w.-]+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w.-]+:)?c\s*>)/gu
const valuePattern = /<(?:[\w.-]+:)?v>([\s\S]*?)<\/(?:[\w.-]+:)?v\s*>/u
const inlinePattern = /<(?:[\w.-]+:)?is>([\s\S]*?)<\/(?:[\w.-]+:)?is\s*>/u
const rowNumber = /\br="(\d+)"/u
const cellReference = /\br="([A-Z]+)/iu
const cellType = /\bt="(\w+)"/u
const cellStyle = /\bs="(\d+)"/u

function cellText(attributes: string, body: string, cells: Cells): string {
  const type = cellType.exec(attributes)?.[1]
  if (type === "inlineStr") return runText(inlinePattern.exec(body)?.[1] ?? "")
  const raw = valuePattern.exec(body)?.[1]
  if (raw === undefined) return ""
  const value = decodeXml(raw)
  switch (type) {
    case "s":
      return cells.shared[Number(value)] ?? ""
    case "b":
      return value === "1" ? "TRUE" : value === "0" ? "FALSE" : value
    case "str":
    case "e":
    case "d":
      return value
    default: {
      if (value === "") return ""
      const number = Number(value)
      if (Number.isNaN(number)) return value
      const shape = cells.shapes[Number(cellStyle.exec(attributes)?.[1] ?? 0)]
      return shape === undefined ? String(number) : serialDate(number, shape, cells.date1904)
    }
  }
}

// Perf: a sheet of 100,000 rows is one string of tens of megabytes, so rows and cells are matched in one pass each,
// with the few attributes a cell needs read by small patterns, not parsed into objects.
function sheetGrid(xml: string, cells: Cells): SheetGrid {
  const rows: (string[] | undefined)[] = []
  let columns = 0
  let next = 0
  for (const row of xml.matchAll(rowPattern)) {
    const number = rowNumber.exec(row[1] ?? "")?.[1]
    const index = number === undefined ? next : Number(number) - 1
    next = index + 1
    const line: (string | undefined)[] = []
    let column = 0
    for (const cell of (row[2] ?? "").matchAll(cellPattern)) {
      const attributes = cell[1] ?? ""
      const reference = cellReference.exec(attributes)?.[1]
      const at = reference === undefined ? column : columnIndex(reference)
      column = at + 1
      const text = cellText(attributes, cell[2] ?? "", cells)
      if (text !== "") line[at] = text
    }
    if (line.length > columns) columns = line.length
    if (line.length > 0) rows[index] = Array.from(line, (text) => text ?? "")
  }
  const empty: string[] = []
  return { rows: Array.from(rows, (row) => row ?? empty), columns }
}

const CURRENT_FOLDER = "."

function partPath(from: string, target: string) {
  if (target.startsWith("/")) return target.slice(1)
  const folder = from.includes("/") ? from.slice(0, from.lastIndexOf("/") + 1) : ""
  const parts: string[] = []
  for (const part of `${folder}${target}`.split("/")) {
    if (part === "..") parts.pop()
    else if (part !== CURRENT_FOLDER && part !== "") parts.push(part)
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

const relationshipId = /(^|:)id$/u

/** Reads an Excel workbook (`.xlsx`, `.xlsm`) into its sheets as text; dates as `2026-03-05` or `2026-03-05 14:30`. */
async function readXlsxBook(input: Bytes): Promise<SheetBook> {
  const files = await readZip(input, (name) => name.endsWith(".xml") || name.endsWith(".rels"))
  const decoder = new TextDecoder()
  const text = (path: string) => {
    const bytes = files.get(path)
    return bytes === undefined ? undefined : decoder.decode(bytes)
  }
  const root = [...targets(text("_rels/.rels")).values()].find((relation) => relation.type.endsWith("/officeDocument"))
  const workbookPath = root ? partPath("", root.target) : "xl/workbook.xml"
  const workbook = text(workbookPath)
  if (workbook === undefined) throw new SheetReadError("it isn't an Excel workbook")
  const relations = targets(text(relsPath(workbookPath)))
  const related = (kind: string) => {
    const found = [...relations.values()].find((relation) => relation.type.endsWith(`/${kind}`))
    return found ? text(partPath(workbookPath, found.target)) : undefined
  }
  const properties = firstElement(workbook, "workbookPr")?.attributes
  const cells: Cells = {
    shared: elementsOf(related("sharedStrings") ?? "", "si").map((item) => runText(item.body)),
    shapes: dateShapes(related("styles")),
    date1904: properties?.date1904 === "1" || properties?.date1904 === "true",
  }
  const sheets = elementsOf(firstElement(workbook, "sheets")?.body ?? "", "sheet").map((sheet) => {
    const key = Object.keys(sheet.attributes).find((name) => name !== "sheetId" && relationshipId.test(name))
    const target = key === undefined ? undefined : relations.get(sheet.attributes[key] ?? "")?.target
    return {
      name: sheet.attributes.name ?? "",
      path: target === undefined ? undefined : partPath(workbookPath, target),
    }
  })
  const grids = new Map<number, SheetGrid>()
  return {
    sheets: sheets.map((sheet) => sheet.name),
    grid(index) {
      const cached = grids.get(index)
      if (cached) return cached
      const path = sheets[index]?.path
      const xml = path === undefined ? undefined : text(path)
      const grid = xml === undefined ? { rows: [], columns: 0 } : sheetGrid(xml, cells)
      grids.set(index, grid)
      return grid
    },
  }
}

export { columnIndex, readXlsxBook }

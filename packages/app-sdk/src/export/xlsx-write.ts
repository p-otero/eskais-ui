import { isBoolean, isNumber, isString } from "../core/guards.ts"
import { escapeXml } from "../files/xml.ts"
import { writeZip } from "../files/zip.ts"
import { valueAt } from "../services/memory-query.ts"
import type { SheetColumn } from "./xlsx.ts"

const CellStyle = { plain: 0, header: 1, day: 2, time: 3 } as const
type CellStyle = (typeof CellStyle)[keyof typeof CellStyle]

const minuteMs = 60_000
const dayMs = 86_400_000
// Spec: Excel's 1900 date system, day 25569 is 1970-01-01 (it counts the 29 February 1900 that never was).
const unixDay = 25_569
const widest = 60
const narrowest = 8

const sheetNameLimit = 31
const sheetNameForbidden = /[\\/?*[\]:]/gu

function sheetName(name: string) {
  const clean = name.replace(sheetNameForbidden, " ").trim().slice(0, sheetNameLimit)
  return clean === "" ? "Sheet1" : clean
}

function columnName(index: number) {
  let name = ""
  for (let rest = index + 1; rest > 0; rest = Math.floor((rest - 1) / 26))
    name = String.fromCharCode(65 + ((rest - 1) % 26)) + name
  return name
}

function text(value: unknown): string {
  if (value === undefined || value === null) return ""
  if (isString(value)) return value
  if (Array.isArray(value)) return value.map(text).join(", ")
  if (value instanceof Date) return value.toISOString()
  return isNumber(value) || isBoolean(value) ? String(value) : JSON.stringify(value)
}

type Cell = { xml: string; width: number }

function cell(reference: string, value: unknown, style: CellStyle = CellStyle.plain): Cell {
  const styled = style === CellStyle.plain ? "" : ` s="${String(style)}"`
  if (isNumber(value) && Number.isFinite(value))
    return { xml: `<c r="${reference}"${styled}><v>${String(value)}</v></c>`, width: String(value).length }
  if (isBoolean(value)) return { xml: `<c r="${reference}"${styled} t="b"><v>${value ? 1 : 0}</v></c>`, width: 5 }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const time = value.getTime() - value.getTimezoneOffset() * minuteMs
    const day = time % dayMs === 0 ? CellStyle.day : CellStyle.time
    const serial = time / dayMs + unixDay
    return {
      xml: `<c r="${reference}" s="${String(day)}"><v>${String(serial)}</v></c>`,
      width: day === CellStyle.day ? 10 : 16,
    }
  }
  const content = text(value)
  if (content === "") return { xml: "", width: 0 }
  const preserve = content.trim() === content ? "" : ' xml:space="preserve"'
  return {
    xml: `<c r="${reference}"${styled} t="inlineStr"><is><t${preserve}>${escapeXml(content)}</t></is></c>`,
    width: Math.max(...content.split("\n").map((line) => line.length)),
  }
}

function valueOf<T>(column: SheetColumn<T>, row: T): unknown {
  if (column.value) return column.value(row)
  if (column.format) return column.format(row)
  return valueAt(row, column.key)
}

const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`

const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`

const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`

// Spec: ECMA-376 §18.8.30, built-in number formats 14 (a short date) and 22 (a short date and time).
const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="22" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`

function workbook(name: string) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escapeXml(sheetName(name))}" sheetId="1" r:id="rId1"/></sheets></workbook>`
}

function worksheet<T>(rows: readonly T[], columns: readonly SheetColumn<T>[]) {
  const widths = columns.map((column) => column.label.length)
  const line = (index: number, cells: Cell[]) => {
    for (const [column, entry] of cells.entries()) widths[column] = Math.max(widths[column] ?? 0, entry.width)
    return `<row r="${String(index + 1)}">${cells.map((entry) => entry.xml).join("")}</row>`
  }
  const header = line(
    0,
    columns.map((column, index) => cell(`${columnName(index)}1`, column.label, CellStyle.header)),
  )
  const body = rows.map((row, rowIndex) =>
    line(
      rowIndex + 1,
      columns.map((column, index) => cell(`${columnName(index)}${String(rowIndex + 2)}`, valueOf(column, row))),
    ),
  )
  const cols = columns
    .map((column, index) => {
      const width = Math.min(widest, Math.max(narrowest, column.width ?? (widths[index] ?? 0) + 2))
      return `<col min="${String(index + 1)}" max="${String(index + 1)}" width="${String(width)}" customWidth="1"/>`
    })
    .join("")
  const last = `${columnName(Math.max(columns.length - 1, 0))}${String(rows.length + 1)}`
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${last}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols === "" ? "" : `<cols>${cols}</cols>`}<sheetData>${header}${body.join("")}</sheetData>${columns.length === 0 ? "" : `<autoFilter ref="A1:${last}"/>`}</worksheet>`
}

/** Rows as the bytes of a one-sheet `.xlsx` workbook; a `Date` is written as its wall-clock time here. */
export async function writeXlsx<T>(
  rows: readonly T[],
  columns: readonly SheetColumn<T>[],
  name = "Sheet1",
): Promise<Uint8Array<ArrayBuffer>> {
  const encoder = new TextEncoder()
  const part = (path: string, xml: string) => ({ name: path, data: encoder.encode(xml) })
  return writeZip([
    part("[Content_Types].xml", contentTypes),
    part("_rels/.rels", rootRels),
    part("xl/workbook.xml", workbook(name)),
    part("xl/_rels/workbook.xml.rels", workbookRels),
    part("xl/styles.xml", styles),
    part("xl/worksheets/sheet1.xml", worksheet(rows, columns)),
  ])
}

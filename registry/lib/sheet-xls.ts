import { dateShapeOf, serialDate, type DateShape } from "@/lib/sheet-dates"
import { SheetReadError, type SheetBook, type SheetGrid } from "@/lib/sheet-types"

// Spec: [MS-CFB] §2.2, the compound file header and its special sector numbers.
const cfbSignature = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
const END_OF_CHAIN = 0xfffffffe
const FREE_SECTOR = 0xffffffff
const HEADER_DIFAT = 109
const DIRECTORY_ENTRY = 128
const STREAM = 2
const ROOT = 5

function isCompoundFile(bytes: Uint8Array): boolean {
  return cfbSignature.every((byte, index) => bytes[index] === byte)
}

/** The streams of a compound file (`.xls`, `.doc`, `.ppt`) by name. */
function readCompoundFile(bytes: Uint8Array): Map<string, Uint8Array> {
  if (!isCompoundFile(bytes) || bytes.byteLength < 512) throw new SheetReadError("it isn't a compound file")
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const sectorSize = 1 << view.getUint16(0x1e, true)
  const miniSectorSize = 1 << view.getUint16(0x20, true)
  const firstDirectory = view.getUint32(0x30, true)
  const miniCutoff = view.getUint32(0x38, true)
  const firstMiniFat = view.getUint32(0x3c, true)
  let difatSector = view.getUint32(0x44, true)
  const perSector = sectorSize / 4
  const sectorOffset = (sector: number) => (sector + 1) * sectorSize
  const sectorCount = Math.floor((bytes.byteLength - sectorSize) / sectorSize) + 1

  const fatSectors: number[] = []
  for (let index = 0; index < HEADER_DIFAT; index += 1) {
    const sector = view.getUint32(0x4c + index * 4, true)
    if (sector !== FREE_SECTOR) fatSectors.push(sector)
  }
  const seenDifat = new Set<number>()
  while (difatSector !== END_OF_CHAIN && difatSector !== FREE_SECTOR && !seenDifat.has(difatSector)) {
    seenDifat.add(difatSector)
    const base = sectorOffset(difatSector)
    if (base + sectorSize > bytes.byteLength) throw new SheetReadError("its sector table is damaged")
    for (let index = 0; index < perSector - 1; index += 1) {
      const sector = view.getUint32(base + index * 4, true)
      if (sector !== FREE_SECTOR) fatSectors.push(sector)
    }
    difatSector = view.getUint32(base + (perSector - 1) * 4, true)
  }
  const fat = new Uint32Array(fatSectors.length * perSector)
  fatSectors.forEach((sector, index) => {
    const base = sectorOffset(sector)
    if (base + sectorSize > bytes.byteLength) throw new SheetReadError("its sector table is damaged")
    for (let entry = 0; entry < perSector; entry += 1)
      fat[index * perSector + entry] = view.getUint32(base + entry * 4, true)
  })

  const chain = (start: number, table: Uint32Array, limit: number) => {
    const sectors: number[] = []
    let sector = start
    while (sector !== END_OF_CHAIN && sector !== FREE_SECTOR) {
      if (sector >= table.length || sectors.length > limit) throw new SheetReadError("a sector chain is damaged")
      sectors.push(sector)
      sector = table[sector]!
    }
    return sectors
  }
  const readChain = (start: number, size?: number) => {
    const sectors = chain(start, fat, sectorCount)
    const out = new Uint8Array(sectors.length * sectorSize)
    sectors.forEach((sector, index) => {
      const base = sectorOffset(sector)
      out.set(bytes.subarray(base, Math.min(base + sectorSize, bytes.byteLength)), index * sectorSize)
    })
    return size === undefined ? out : out.subarray(0, size)
  }

  const directory = readChain(firstDirectory)
  const entries: { name: string; type: number; start: number; size: number }[] = []
  const directoryView = new DataView(directory.buffer, directory.byteOffset, directory.byteLength)
  const utf16 = new TextDecoder("utf-16le")
  for (let offset = 0; offset + DIRECTORY_ENTRY <= directory.byteLength; offset += DIRECTORY_ENTRY) {
    const nameLength = directoryView.getUint16(offset + 0x40, true)
    const type = directoryView.getUint8(offset + 0x42)
    if (type === 0) continue
    entries.push({
      name: utf16.decode(directory.subarray(offset, offset + Math.max(0, Math.min(64, nameLength) - 2))),
      type,
      start: directoryView.getUint32(offset + 0x74, true),
      size: directoryView.getUint32(offset + 0x78, true),
    })
  }
  const root = entries.find((entry) => entry.type === ROOT)
  const miniStream = root ? readChain(root.start, root.size) : new Uint8Array()
  const miniFatBytes = firstMiniFat === END_OF_CHAIN ? new Uint8Array() : readChain(firstMiniFat)
  const miniFat = new Uint32Array(miniFatBytes.byteLength / 4)
  const miniFatView = new DataView(miniFatBytes.buffer, miniFatBytes.byteOffset, miniFatBytes.byteLength)
  for (let index = 0; index < miniFat.length; index += 1) miniFat[index] = miniFatView.getUint32(index * 4, true)

  const streams = new Map<string, Uint8Array>()
  for (const entry of entries) {
    if (entry.type !== STREAM) continue
    if (entry.size >= miniCutoff) {
      streams.set(entry.name, readChain(entry.start, entry.size))
      continue
    }
    const sectors = chain(entry.start, miniFat, miniFat.length)
    const out = new Uint8Array(sectors.length * miniSectorSize)
    sectors.forEach((sector, index) => {
      const base = sector * miniSectorSize
      out.set(miniStream.subarray(base, base + miniSectorSize), index * miniSectorSize)
    })
    streams.set(entry.name, out.subarray(0, entry.size))
  }
  return streams
}

// Spec: [MS-XLS] §2.3, the record types this reader needs.
const RecordType = {
  bof: 0x0809,
  eof: 0x000a,
  boundSheet: 0x0085,
  sst: 0x00fc,
  continue: 0x003c,
  dateMode: 0x0022,
  format: 0x041e,
  xf: 0x00e0,
  filePass: 0x002f,
  labelSst: 0x00fd,
  label: 0x0204,
  number: 0x0203,
  rk: 0x027e,
  mulRk: 0x00bd,
  boolErr: 0x0205,
  formula: 0x0006,
  string: 0x0207,
} as const

const BIFF8 = 0x0600
const WORKSHEET = 0x0010
const errorText: Readonly<Record<number, string>> = {
  0x00: "#NULL!",
  0x07: "#DIV/0!",
  0x0f: "#VALUE!",
  0x17: "#REF!",
  0x1d: "#NAME?",
  0x24: "#NUM!",
  0x2a: "#N/A",
}

type BiffRecord = { type: number; start: number; length: number }

function records(stream: Uint8Array, from: number) {
  const view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength)
  const found: BiffRecord[] = []
  let offset = from
  while (offset + 4 <= stream.byteLength) {
    const type = view.getUint16(offset, true)
    const length = view.getUint16(offset + 2, true)
    found.push({ type, start: offset + 4, length })
    offset += 4 + length
    if (type === RecordType.eof) break
  }
  return found
}

// Spec: a BIFF8 string whose characters run into a CONTINUE record goes on after one byte that says again whether
// they take one byte or two.
class Segments {
  private readonly stream: Uint8Array
  private readonly parts: readonly BiffRecord[]
  private part = 0
  private at: number

  constructor(stream: Uint8Array, parts: readonly BiffRecord[]) {
    this.stream = stream
    this.parts = parts
    this.at = parts[0]?.start ?? 0
  }

  private left() {
    const part = this.parts[this.part]
    return part ? part.start + part.length - this.at : 0
  }

  private advance() {
    while (this.left() <= 0 && this.part < this.parts.length - 1) {
      this.part += 1
      this.at = this.parts[this.part]!.start
    }
  }

  get done() {
    this.advance()
    return this.left() <= 0
  }

  byte() {
    this.advance()
    if (this.left() <= 0) throw new SheetReadError("a record ends early")
    const value = this.stream[this.at]!
    this.at += 1
    return value
  }

  uint16() {
    return this.byte() | (this.byte() << 8)
  }

  int32() {
    return this.uint16() | (this.uint16() << 16)
  }

  skip(count: number) {
    for (let remaining = count; remaining > 0;) {
      this.advance()
      const step = Math.min(remaining, this.left())
      if (step <= 0) throw new SheetReadError("a record ends early")
      this.at += step
      remaining -= step
    }
  }

  characters(count: number, wide: boolean) {
    let text = ""
    let twoBytes = wide
    for (let index = 0; index < count; index += 1) {
      if (this.left() <= 0) {
        this.advance()
        twoBytes = (this.byte() & 1) === 1
      }
      text += String.fromCharCode(twoBytes ? this.uint16() : this.byte())
    }
    return text
  }

  // Spec: [MS-XLS] §2.5.293 XLUnicodeRichExtendedString, and §2.5.294 XLUnicodeString with `long` set.
  unicodeString(long: boolean) {
    const count = long ? this.uint16() : this.byte()
    const flags = this.byte()
    const runs = flags & 0x08 ? this.uint16() : 0
    const extension = flags & 0x04 ? this.int32() : 0
    const text = this.characters(count, (flags & 1) === 1)
    this.skip(runs * 4 + extension)
    return text
  }
}

function withContinues(list: readonly BiffRecord[], index: number) {
  const parts = [list[index]!]
  for (let next = index + 1; list[next]?.type === RecordType.continue; next += 1) parts.push(list[next]!)
  return parts
}

function rkNumber(rk: number) {
  const scaled = (rk & 1) === 1
  let value: number
  if (rk & 2) value = rk >> 2
  else {
    const view = new DataView(new ArrayBuffer(8))
    view.setUint32(0, rk & 0xfffffffc, false)
    value = view.getFloat64(0, false)
  }
  return scaled ? value / 100 : value
}

function formatNumber(value: number, shape: DateShape | undefined, date1904: boolean) {
  if (shape === undefined || value < 0) return String(value)
  return serialDate(value, shape, date1904)
}

/** Reads a legacy Excel workbook (`.xls`, BIFF8 from Excel 97 to 2003) into its sheets as text. */
function readXlsBook(bytes: Uint8Array): SheetBook {
  const streams = readCompoundFile(bytes)
  const stream = streams.get("Workbook") ?? streams.get("WORKBOOK")
  if (!stream) {
    if (streams.has("Book")) throw new SheetReadError("workbooks older than Excel 97 aren't supported")
    throw new SheetReadError("it isn't an Excel workbook")
  }
  const view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength)
  const globals = records(stream, 0)
  const bof = globals[0]
  if (bof?.type !== RecordType.bof || view.getUint16(bof.start, true) !== BIFF8)
    throw new SheetReadError("workbooks older than Excel 97 aren't supported")

  const sheets: { name: string; offset: number }[] = []
  let shared: string[] = []
  let date1904 = false
  const formats = new Map<number, string>()
  const xfFormats: number[] = []
  globals.forEach((record, index) => {
    const segments = () => new Segments(stream, withContinues(globals, index))
    switch (record.type) {
      case RecordType.filePass:
        throw new SheetReadError("encrypted workbooks aren't supported")
      case RecordType.boundSheet: {
        const kind = view.getUint8(record.start + 5)
        const reader = new Segments(stream, [{ ...record, start: record.start + 6, length: record.length - 6 }])
        if (kind === 0) sheets.push({ name: reader.unicodeString(false), offset: view.getUint32(record.start, true) })
        break
      }
      case RecordType.sst: {
        const reader = segments()
        reader.skip(4)
        const unique = reader.int32()
        shared = []
        for (let count = 0; count < unique && !reader.done; count += 1) shared.push(reader.unicodeString(true))
        break
      }
      case RecordType.dateMode:
        date1904 = view.getUint16(record.start, true) === 1
        break
      case RecordType.format: {
        const reader = segments()
        const id = reader.uint16()
        formats.set(id, reader.unicodeString(true))
        break
      }
      case RecordType.xf:
        xfFormats.push(view.getUint16(record.start + 2, true))
        break
    }
  })
  const shapes = xfFormats.map((id) => dateShapeOf(id, formats.get(id)))

  const readSheet = (offset: number): SheetGrid => {
    const list = records(stream, offset)
    if (list[0]?.type !== RecordType.bof || view.getUint16(list[0].start + 2, true) !== WORKSHEET)
      return { rows: [], columns: 0 }
    const rows: ((string | undefined)[] | undefined)[] = []
    let columns = 0
    let pendingString: { row: number; column: number } | undefined
    const put = (row: number, column: number, text: string) => {
      if (text === "") return
      const line = (rows[row] ??= [])
      line[column] = text
      if (column + 1 > columns) columns = column + 1
    }
    const number = (record: BiffRecord) => {
      const style = view.getUint16(record.start + 4, true)
      return (value: number) => formatNumber(value, shapes[style], date1904)
    }
    list.forEach((record, index) => {
      if (record.length < 6 && record.type !== RecordType.string) return
      const row = view.getUint16(record.start, true)
      const column = view.getUint16(record.start + 2, true)
      switch (record.type) {
        case RecordType.labelSst:
          put(row, column, shared[view.getUint32(record.start + 6, true)] ?? "")
          break
        case RecordType.label: {
          const reader = new Segments(stream, [
            { ...record, start: record.start + 6, length: record.length - 6 },
            ...withContinues(list, index).slice(1),
          ])
          put(row, column, reader.unicodeString(true))
          break
        }
        case RecordType.number:
          put(row, column, number(record)(view.getFloat64(record.start + 6, true)))
          break
        case RecordType.rk:
          put(row, column, number(record)(rkNumber(view.getUint32(record.start + 6, true))))
          break
        case RecordType.mulRk: {
          const last = view.getUint16(record.start + record.length - 2, true)
          for (let at = column; at <= last; at += 1) {
            const cell = record.start + 4 + (at - column) * 6
            const style = view.getUint16(cell, true)
            put(row, at, formatNumber(rkNumber(view.getUint32(cell + 2, true)), shapes[style], date1904))
          }
          break
        }
        case RecordType.boolErr: {
          const value = view.getUint8(record.start + 6)
          const isError = view.getUint8(record.start + 7) === 1
          put(row, column, isError ? (errorText[value] ?? "#ERROR") : value ? "TRUE" : "FALSE")
          break
        }
        case RecordType.formula: {
          const result = record.start + 6
          if (view.getUint16(result + 6, true) !== 0xffff) {
            put(row, column, number(record)(view.getFloat64(result, true)))
            break
          }
          const kind = view.getUint8(result)
          if (kind === 0) pendingString = { row, column }
          else if (kind === 1) put(row, column, view.getUint8(result + 2) ? "TRUE" : "FALSE")
          else if (kind === 2) put(row, column, errorText[view.getUint8(result + 2)] ?? "#ERROR")
          break
        }
        case RecordType.string: {
          if (!pendingString) break
          const reader = new Segments(stream, withContinues(list, index))
          put(pendingString.row, pendingString.column, reader.unicodeString(true))
          pendingString = undefined
          break
        }
      }
    })
    const empty: string[] = []
    return { rows: Array.from(rows, (line) => (line ? Array.from(line, (text) => text ?? "") : empty)), columns }
  }

  const grids = new Map<number, SheetGrid>()
  return {
    sheets: sheets.map((sheet) => sheet.name),
    grid(index) {
      const cached = grids.get(index)
      if (cached) return cached
      const sheet = sheets[index]
      const grid = sheet ? readSheet(sheet.offset) : { rows: [], columns: 0 }
      grids.set(index, grid)
      return grid
    },
  }
}

export { isCompoundFile, readCompoundFile, readXlsBook }

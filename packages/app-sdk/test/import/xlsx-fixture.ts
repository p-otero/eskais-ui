import { deflateRawSync } from "node:zlib"

import { crc32 } from "../../src/files/zip.ts"

type Part = { name: string; xml: string; stored?: boolean }

/** A zip built with Node's zlib, apart from the App SDK's own writer, so the reader is tested against other bytes. */
export function zipOf(parts: readonly Part[]): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder()
  const chunks: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0
  for (const part of parts) {
    const name = Buffer.from(encoder.encode(part.name))
    const data = Buffer.from(encoder.encode(part.xml))
    const body = part.stored === true ? data : deflateRawSync(data)
    const method = part.stored === true ? 0 : 8
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(body.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    chunks.push(local, name, body)
    directory.push(central, name)
    offset += local.length + name.length + body.length
  }
  const size = directory.reduce((sum, chunk) => sum + chunk.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(parts.length, 8)
  end.writeUInt16LE(parts.length, 10)
  end.writeUInt32LE(size, 12)
  end.writeUInt32LE(offset, 16)
  const all = Buffer.concat([...chunks, ...directory, end])
  const bytes = new Uint8Array(new ArrayBuffer(all.length))
  bytes.set(all)
  return bytes
}

const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"

/**
 * A workbook as Excel writes one: shared strings (one with rich-text runs and a phonetic run), styles with the
 * built-in short date (14) and a custom date-time format, two sheets, the second with inline strings and an `x:`
 * prefix, and the sheet relation as an absolute target.
 */
export function customersWorkbook({ date1904 = false } = {}) {
  const shared = ["Nombre", "E-mail", "País", "Alta", "Activo", "Atlas S.L.", "hola@atlas.test", "Cielo & Co"]
  const sharedXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="${main}" count="9" uniqueCount="9">${shared
    .map((text) =>
      text === "Cielo & Co"
        ? `<si><r><rPr><b/></rPr><t>Cielo</t></r><r><t xml:space="preserve"> &amp; Co</t></r><rPh sb="0" eb="1"><t>X</t></rPh></si>`
        : `<si><t>${text.replace("&", "&amp;")}</t></si>`,
    )
    .join("")}<si><t>Tab_x0009_bed</t></si></sst>`
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${main}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy\\ hh:mm"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="4" applyNumberFormat="1"/></cellXfs></styleSheet>`
  const first = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${main}"><dimension ref="A1:F4"/><sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c></row>
<row r="2"><c r="A2" t="s"><v>5</v></c><c r="B2" t="s"><v>6</v></c><c r="C2"><v>34</v></c><c r="D2" s="1"><v>46086</v></c><c r="E2" t="b"><v>1</v></c><c r="F2" s="3"><v>1234.5</v></c></row>
<row r="4"><c r="A4" t="s"><v>7</v></c><c r="C4"><v>351</v></c><c r="D4" s="2"><v>46086.5</v></c><c r="E4" t="b"><v>0</v></c></row>
<row r="5"><c r="A5" s="0"/></row>
<row r="6"><c r="A6" t="s"><v>8</v></c><c r="C6"><v>59</v></c><c r="D6" s="1"><v>59</v></c></row>
</sheetData></worksheet>`
  const second = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<x:worksheet xmlns:x="${main}"><x:sheetData><x:row><x:c t="inlineStr"><x:is><x:t>Código</x:t></x:is></x:c><x:c t="inlineStr"><x:is><x:t>Total</x:t></x:is></x:c></x:row><x:row><x:c t="inlineStr"><x:is><x:t>&lt;A-1&gt;</x:t></x:is></x:c><x:c t="str"><x:f>1+1</x:f><x:v>2</x:v></x:c></x:row></x:sheetData></x:worksheet>`
  return zipOf([
    {
      name: "[Content_Types].xml",
      xml: `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`,
    },
    {
      name: "_rels/.rels",
      xml: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      stored: true,
    },
    {
      name: "xl/workbook.xml",
      xml: `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${main}" xmlns:r="${rel}"><workbookPr${date1904 ? ' date1904="1"' : ""}/><sheets><sheet name="Clientes" sheetId="1" r:id="rId1"/><sheet name="Otros" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      xml: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="/xl/worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${rel}/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId4" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    },
    { name: "xl/sharedStrings.xml", xml: sharedXml },
    { name: "xl/styles.xml", xml: styles },
    { name: "xl/worksheets/sheet1.xml", xml: first },
    { name: "xl/worksheets/sheet2.xml", xml: second },
  ])
}

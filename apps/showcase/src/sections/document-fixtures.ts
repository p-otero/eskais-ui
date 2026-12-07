import bookUrl from "../../../../test/fixtures/document-viewer/book.xlsx?url"
import legacyBookUrl from "../../../../test/fixtures/document-viewer/book.xls?url"
import reportDocxUrl from "../../../../test/fixtures/document-viewer/report.docx?url"
import reportPdfUrl from "../../../../test/fixtures/document-viewer/report.pdf?url"

const regions = ["North", "South", "East", "West", "Central"]

/** A CSV of `rows` orders, made in the page, for the 100,000-row case. */
function ordersCsv(rows: number) {
  const lines = ["order,region,customer,amount,placed"]
  for (let row = 1; row <= rows; row += 1) {
    const day = String((row % 28) + 1).padStart(2, "0")
    const month = String((row % 12) + 1).padStart(2, "0")
    lines.push(
      `${String(10_000 + row)},${regions[row % regions.length]!},"Customer ${String(row % 977)}, Ltd",${((row * 37) % 5000).toFixed(2)},2026-${month}-${day}`,
    )
  }
  return new File([lines.join("\n")], `orders-${String(rows)}.csv`, { type: "text/csv" })
}

/** A PDF of `pages` text pages in Helvetica, which pdf.js draws without an embedded font, for the 300-page case. */
function longPdf(pages: number) {
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ]
  const kids: string[] = []
  for (let page = 1; page <= pages; page += 1) {
    const lines = Array.from(
      { length: 40 },
      (_, line) => `(Page ${String(page)}, line ${String(line + 1)}: revenue by region and quarter.) Tj T*`,
    )
    const content = `BT /F1 11 Tf 14 TL 56 780 Td (Chapter ${String(Math.ceil(page / 10))}) Tj T* T* ${lines.join(" ")} ET`
    objects.push(`<< /Length ${String(content.length)} >>\nstream\n${content}\nendstream`)
    const contentId = objects.length
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${String(contentId)} 0 R >>`,
    )
    kids.push(`${String(objects.length)} 0 R`)
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${String(pages)} >>`
  let body = "%PDF-1.4\n"
  const offsets = objects.map((object, index) => {
    const offset = body.length
    body += `${String(index + 1)} 0 obj\n${object}\nendobj\n`
    return offset
  })
  const xref = body.length
  body += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`
  body += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")
  body += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`
  return new File([body], `handbook-${String(pages)}-pages.pdf`, { type: "application/pdf" })
}

export { bookUrl, legacyBookUrl, longPdf, ordersCsv, reportDocxUrl, reportPdfUrl }

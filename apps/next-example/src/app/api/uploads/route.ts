import { invoiceMaxSize } from "../../../admin/uploads"
import { pdfType, uploads } from "../../../admin/upload-store"

/** Signs a one-time URL for a PDF of at most 10 MB: `{ url, method, ref }`, the `SignedTarget` the upload reads. */
export async function POST(request: Request) {
  const body: unknown = await request.json()
  const name = typeof body === "object" && body !== null && "name" in body ? String(body.name) : ""
  const size = typeof body === "object" && body !== null && "size" in body ? Number(body.size) : Number.NaN
  if (!name.toLowerCase().endsWith(".pdf") || !(size <= invoiceMaxSize))
    return Response.json({ message: "Only PDF files up to 10 MB.", reason: "validation" }, { status: 422 })
  const id = crypto.randomUUID()
  const token = crypto.randomUUID()
  uploads.set(id, { name, type: pdfType, token })
  const path = `/api/uploads/${id}/${encodeURIComponent(name)}`
  return Response.json({ url: `${path}?token=${token}`, method: "PUT", ref: path })
}

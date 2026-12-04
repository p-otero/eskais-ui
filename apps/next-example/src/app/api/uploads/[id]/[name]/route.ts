import { invoiceMaxSize } from "../../../../../admin/uploads"
import { uploads } from "../../../../../admin/upload-store"

type Params = { params: Promise<{ id: string; name: string }> }

/** Takes the file at the URL `POST /api/uploads` signed, once. */
export async function PUT(request: Request, { params }: Params) {
  const { id } = await params
  const stored = uploads.get(id)
  const token = new URL(request.url).searchParams.get("token")
  if (!stored || stored.bytes !== undefined || token !== stored.token)
    return Response.json({ message: "This upload URL isn't valid anymore." }, { status: 403 })
  const bytes = await request.arrayBuffer()
  if (bytes.byteLength > invoiceMaxSize) return Response.json({ message: "The file is too large." }, { status: 413 })
  uploads.set(id, { ...stored, bytes })
  return new Response(null, { status: 200 })
}

/** Serves a stored file. */
export async function GET(_request: Request, { params }: Params) {
  const { id } = await params
  const stored = uploads.get(id)
  if (stored?.bytes === undefined) return new Response(null, { status: 404 })
  return new Response(stored.bytes, {
    headers: {
      "content-type": stored.type,
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(stored.name)}`,
    },
  })
}

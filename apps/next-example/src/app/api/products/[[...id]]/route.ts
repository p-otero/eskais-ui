import { DecisionKind, ErrorFormat, ResourceAction } from "@eskais/app-sdk"
import { resourceHandler, type NextRouteContext } from "@eskais/app-sdk/next/server"

import { backend } from "../../../../admin/backend"
import { productsBackend } from "../../../../admin/product-query"
import { dropProductImage, readProductImage, storeProductImage } from "../../../../admin/purchasing-backend"
import { products } from "../../../../admin/resources"
import { productImageMaxSize, productImageTypes } from "../../../../admin/schemas"
import { getSession } from "../../../../admin/session"
import { requestLocale } from "../../../../i18n/locale"

const handler = resourceHandler(products, {
  service: backend.products,
  session: getSession,
  locale: requestLocale,
  errorFormat: ErrorFormat.spring,
  query: productsBackend,
  requireSignIn: true,
})

export const { POST, PATCH } = handler

const ProductSegment = { image: "image" } as const

async function imageOf(context: NextRouteContext) {
  const { id } = await context.params
  const path = Array.isArray(id) ? id : []
  return path.length === 2 && path[1] === ProductSegment.image ? Number(path[0]) : undefined
}

async function writable() {
  const session = await getSession()
  const allowed = products.check(ResourceAction.update, undefined, { session, notAllowed: "Not allowed." })
  return allowed.kind === DecisionKind.allowed ? undefined : Response.json({ message: allowed.reason }, { status: 403 })
}

async function withImage(id: number, imageUrl: string | null, request: Request) {
  const context = { signal: request.signal, session: await getSession() }
  return backend.products.update(id, { imageUrl }, context)
}

export async function GET(request: Request, context: NextRouteContext) {
  const image = await imageOf(context)
  if (image === undefined) return handler.GET(request, context)
  const stored = readProductImage(image)
  if (!stored) return Response.json({ message: "This product has no image." }, { status: 404 })
  return new Response(stored.bytes, {
    headers: { "content-type": stored.type, "cache-control": "private, max-age=3600" },
  })
}

// Spec: the bench's image endpoint: the raw file as the body with its type, answered with the updated product.
export async function PUT(request: Request, context: NextRouteContext) {
  const image = await imageOf(context)
  if (image === undefined) return handler.PUT(request, context)
  const refused = await writable()
  if (refused) return refused
  const type = request.headers.get("content-type") ?? ""
  if (!productImageTypes.some((accepted) => accepted === type))
    return Response.json({ message: "Image must be PNG, JPEG or WebP." }, { status: 415 })
  const bytes = await request.arrayBuffer()
  if (bytes.byteLength > productImageMaxSize)
    return Response.json({ message: "Image must be 2 MB or smaller." }, { status: 413 })
  return Response.json(await withImage(image, storeProductImage(image, type, bytes), request))
}

export async function DELETE(request: Request, context: NextRouteContext) {
  const image = await imageOf(context)
  if (image === undefined) return handler.DELETE(request, context)
  const refused = await writable()
  if (refused) return refused
  dropProductImage(image)
  return Response.json(await withImage(image, null, request))
}

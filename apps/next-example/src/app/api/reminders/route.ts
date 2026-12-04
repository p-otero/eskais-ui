// Spec: where the example's payment reminders go. A real app sends an email here; this one only answers when.
export async function POST(request: Request) {
  const body: unknown = await request.json()
  const orderId = typeof body === "object" && body !== null && "orderId" in body ? body.orderId : undefined
  if (typeof orderId !== "number") return Response.json({ detail: "orderId is a number." }, { status: 422 })
  return Response.json({ orderId, sentAt: new Date().toISOString() }, { status: 201 })
}

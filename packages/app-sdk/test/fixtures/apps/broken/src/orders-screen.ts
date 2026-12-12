const ordersApi = "/api/orders"

export async function loadOrders() {
  const response = await fetch(ordersApi)
  const body: unknown = await response.json()
  return body
}

export function loadOrder(id: number) {
  return window.fetch(`/api/orders/${String(id)}`)
}

export async function syncStatus(): Promise<{ pending: number }> {
  const response = await fetch("/api/sync")
  const body = (await response.json().catch(() => ({}))) as { message?: string }
  if (!response.ok) throw new Error(body.message ?? response.statusText)
  return body as { pending: number }
}

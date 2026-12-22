export type Project = { id: string; name: string; openTasks: number; lastUpdate: string | null }

export type AppState = { projects: Project[]; version: number }

let etag: string | undefined
let last: AppState | undefined

/** The whole state in one payload; an unchanged one comes back as a 304 and the copy we hold stays. */
export async function readState(): Promise<AppState> {
  const response = await fetch("/api/state", { headers: etag === undefined ? {} : { "If-None-Match": etag } })
  if (response.status === 304 && last !== undefined) return last
  if (!response.ok) throw new Error(`The server answered ${String(response.status)}.`)
  etag = response.headers.get("ETag") ?? undefined
  last = (await response.json()) as AppState
  return last
}

export function forgetState() {
  etag = undefined
  last = undefined
}

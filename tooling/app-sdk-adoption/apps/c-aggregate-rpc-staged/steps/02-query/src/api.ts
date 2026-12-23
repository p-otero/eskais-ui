import { defineQuery, QueryAnswer } from "@eskais/app-sdk"

export type Project = { id: string; name: string; openTasks: number; lastUpdate: string | null }

export type AppState = { projects: Project[]; version: number }

let etag: string | undefined

/** The whole state in one payload; an unchanged one comes back as a 304 and the copy we hold stays. */
export const appState = defineQuery<AppState>({
  key: ["state"],
  read: async ({ signal }) => {
    const response = await fetch("/api/state", { signal, headers: etag === undefined ? {} : { "If-None-Match": etag } })
    if (response.status === 304) return QueryAnswer.unchanged
    if (!response.ok) throw new Error(`The server answered ${String(response.status)}.`)
    etag = response.headers.get("ETag") ?? undefined
    return (await response.json()) as AppState
  },
})

/** Calls one of the server's procedures; a refusal comes back as `{ error }` with a 200. */
export async function call(name: string, args: Record<string, unknown>): Promise<void> {
  const response = await fetch(`/api/rpc/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  })
  const body = (await response.json().catch(() => ({}))) as { error?: string }
  if (body.error !== undefined) throw new Error(body.error)
  if (!response.ok) throw new Error(`The server answered ${String(response.status)}.`)
}

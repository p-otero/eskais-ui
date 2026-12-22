import type { SavedView, Session, ViewSharing } from "../../src/index.ts"
import { DecisionKind } from "../../src/core/constants.ts"

const isView = (value: unknown): value is SavedView<unknown> =>
  typeof value === "object" && value !== null && "id" in value && "label" in value && "state" in value

const problem = (status: number, detail: string) => Response.json({ status, detail }, { status })

/** A backend that keeps views as the OpenAPI contract describes `/api/views`, for whoever is signed in. */
export function viewsBackend(sharing: ViewSharing, first: Session, views: readonly SavedView<unknown>[] = []) {
  const kept = new Map(views.map((view) => [view.id, view]))
  let session = first

  return {
    view: (id: string) => kept.get(id),
    signIn(next: Session) {
      session = next
    },
    fetch(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
      const url = new URL(input instanceof Request ? input.url : input, "https://app.test")
      const id = decodeURIComponent(url.pathname.replace(/^\/api\/views\/?/u, ""))
      if (id === "") {
        const resource = url.searchParams.get("resource")
        const seen = [...kept.values()].filter((view) => view.resource === resource && sharing.sees(view, { session }))
        return Promise.resolve(Response.json(seen))
      }
      const current = kept.get(id)
      if (current !== undefined && !sharing.sees(current, { session }))
        return Promise.resolve(problem(404, "No such view."))
      const allowed = current === undefined || sharing.checkEdit(current, { session }).kind === DecisionKind.allowed
      if (!allowed) return Promise.resolve(problem(403, "Not your view."))
      if (init.method === "DELETE") {
        kept.delete(id)
        return Promise.resolve(new Response(null, { status: 204 }))
      }
      const body: unknown = JSON.parse(String(init.body))
      if (!isView(body)) return Promise.resolve(problem(422, "Not a view."))
      kept.set(id, body)
      return Promise.resolve(Response.json(body))
    },
  }
}

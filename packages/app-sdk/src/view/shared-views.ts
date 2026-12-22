import { ServiceErrorKind } from "../core/constants.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { ownText } from "../i18n/current-locale.ts"
import { handlerEn } from "../i18n/catalog-en-parts.ts"
import { HttpMethod } from "../services/http-method.ts"
import { restBase, restClient, type RestClientOptions } from "../services/rest-json.ts"
import { isSavedView, type SavedView, type ViewStore } from "./saved-views.ts"

const english = { handler: handlerEn }

export type RestViewsOptions = RestClientOptions

function viewsOf(raw: unknown): SavedView<never>[] {
  return Array.isArray(raw) ? raw.filter(isSavedView) : []
}

function one<F>(raw: unknown): SavedView<F> {
  const [view] = viewsOf([raw])
  if (view === undefined)
    throw new ServiceFailure(serviceError(ServiceErrorKind.server, ownText(english, "handler.failed")))
  return view
}

/**
 * A `ViewStore` on the backend: the person's views and the ones shared with their role, team or tenant, so they follow
 * the person to another device and reach colleagues. `GET <base>?resource=` lists, `PUT <base>/<id>` saves and
 * `DELETE <base>/<id>` removes, as the OpenAPI contract describes.
 */
export function restViews<F>(base: string, options: RestViewsOptions = {}): ViewStore<F> {
  const call = restClient(options)
  const root = restBase(base)
  const pathOf = (id: string) => `${root}/${encodeURIComponent(id)}`
  return {
    list: async (resource, context) =>
      viewsOf(await call(HttpMethod.get, `${root}?resource=${encodeURIComponent(resource)}`, context)),
    save: async (view, context) => one<F>(await call(HttpMethod.put, pathOf(view.id), context, view)),
    async remove(id, context) {
      await call(HttpMethod.delete, pathOf(id), context)
    },
  }
}

import { ActionRefusedError } from "@eskais/app-sdk"
import { actionTargetOf, RefusalSubject, refuseUnknown } from "@eskais/app-sdk/blocks"
import { dataLabelsOf } from "@eskais/app-sdk"
import { sessionScope } from "@eskais/app-sdk"
import {
  ActionScope,
  DecisionKind,
  RefusalKind,
  ServiceErrorKind,
  type ActionOn,
  type AnyAction,
  type AnyResource,
} from "@eskais/app-sdk"
import { resourceDetailKey } from "@eskais/app-sdk/blocks/react"
import { type DataLayerValue } from "@eskais/app-sdk/react"
import type { QueryClient } from "@tanstack/react-query"

import { isRecord } from "@/lib/narrow"

type ActionTargetContext = {
  action: AnyAction
  resource: AnyResource | undefined
  selection: (() => ActionOn<unknown>) | undefined
  client: QueryClient
  layer: Pick<DataLayerValue, "session" | "errors" | "locale">
}

const targetShapes = 'run({ target: { id } }), run({ target: { ids: [...] } }) or run({ target: "selection" })'

function isId(value: unknown): value is string | number {
  return typeof value === "string" || typeof value === "number"
}

const needsRow = (action: AnyAction) => action.scope !== ActionScope.global

/** Why an agent's `target` can't name the rows the action runs on, or nothing; it doesn't read the rows. */
function actionTargetProblem(raw: unknown, { action, selection, layer }: ActionTargetContext): string | undefined {
  if (raw === undefined || raw === null) return needsRow(action) ? `it needs a row; pass ${targetShapes}` : undefined
  if (raw === "selection") return selection ? undefined : dataLabelsOf(layer.locale).refusals.noSelection
  if (isRecord(raw) && isId(raw.id)) return undefined
  if (isRecord(raw) && Array.isArray(raw.ids) && raw.ids.length > 0 && raw.ids.every(isId)) return undefined
  return `its target is { id }, { ids: [...] } or "selection"; pass ${targetShapes}`
}

/** Reads the rows an agent's `target` names; an id no record has, or an empty selection, is refused with why. */
async function resolveActionTarget(raw: unknown, context: ActionTargetContext): Promise<ActionOn<unknown>> {
  const { action, resource, selection, client, layer } = context
  const rowOf = async (given: unknown): Promise<unknown> => {
    if (!resource)
      throw new ActionRefusedError(action.id, {
        kind: DecisionKind.denied,
        code: RefusalKind.unavailable,
        reason: "it has no resource to find the row in",
      })
    const id: unknown = resource.parseId(String(given))
    try {
      return await client.query<unknown>({
        queryKey: resourceDetailKey(resource, resource.idKey(id), sessionScope(layer.session)),
        queryFn: ({ signal }) => resource.service.get(id, { signal, session: layer.session }),
        staleTime: resource.staleTime,
      })
    } catch (error) {
      if (layer.errors.classify(error).kind === ServiceErrorKind.notFound)
        throw new ActionRefusedError(
          action.id,
          {
            kind: DecisionKind.denied,
            code: RefusalKind.unavailable,
            reason: refuseUnknown(RefusalSubject.record, String(given), layer.locale).reason,
          },
          dataLabelsOf(layer.locale).refusal,
        )
      throw error
    }
  }
  let on: ActionOn<unknown>
  if (raw === "selection" && selection) on = selection()
  else if (isRecord(raw) && raw.id !== undefined) on = await rowOf(raw.id)
  else if (isRecord(raw) && Array.isArray(raw.ids)) on = await Promise.all(raw.ids.map(rowOf))
  if (needsRow(action) && action.countOf(actionTargetOf(on)) === 0)
    throw new ActionRefusedError(
      action.id,
      {
        kind: DecisionKind.denied,
        code: RefusalKind.unavailable,
        reason: dataLabelsOf(layer.locale).refusals.nothingSelected,
      },
      dataLabelsOf(layer.locale).refusal,
    )
  return on
}

export { actionTargetProblem, resolveActionTarget }
export type { ActionTargetContext }

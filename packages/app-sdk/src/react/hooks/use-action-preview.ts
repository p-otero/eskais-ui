"use client"

import { useQuery } from "@tanstack/react-query"

import type { ActionTarget, AnyAction } from "../../action/action.ts"
import type { ActionPreview } from "../../action/action-preview.ts"
import { idsOf, rowsOf, stable } from "../../approval/approval-call.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import { sessionScope } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"
import { useDataLayer } from "../data-layer.tsx"

export type ActionPreviewState = {
  preview: ActionPreview | undefined
  isLoading: boolean
  /** Why there's no preview: the action declares none, the session can't run it, or its `preview` failed. */
  error: ServiceError | undefined
}

function previewKeyOf(action: AnyAction, target: ActionTarget<unknown>, input: unknown) {
  const resource = action.options.resource
  const rows = resource ? idsOf(target, resource) : rowsOf(target)
  return stable([target.kind, rows, input ?? null])
}

/**
 * What the action would change on `target` with `input`, nothing committed: its `preview`, checked like a run with the
 * layer's session (or `options.session`, an agent's). Off while `enabled` is false, as a confirm step that isn't open.
 */
export function useActionPreview(
  action: AnyAction,
  target: ActionTarget<unknown>,
  input?: unknown,
  options: { enabled?: boolean; session?: Session | undefined } = {},
): ActionPreviewState {
  const layer = useDataLayer()
  const session = options.session ?? layer.session
  const enabled = action.previews && options.enabled !== false
  const query = useQuery({
    queryKey: ["eskais-app", "preview", action.id, sessionScope(session), previewKeyOf(action, target, input)],
    enabled,
    staleTime: 0,
    gcTime: 0,
    queryFn: ({ signal }) => action.preview(target, input, { signal, session }),
  })
  return {
    preview: enabled ? query.data : undefined,
    isLoading: enabled && query.isLoading,
    error: enabled && query.error ? toServiceError(query.error) : undefined,
  }
}

"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState, useSyncExternalStore } from "react"

import type { ActionTarget, AnyAction } from "../../action/action.ts"
import type { ActionPreview } from "../../action/action-preview.ts"
import type { ServiceError } from "../../core/errors.ts"
import type { Session } from "../../session/session.ts"
import { createActionPreviewBinding, type ActionPreviewBindingInputs } from "../action-preview-controller.ts"
import { useDataLayer } from "../data-layer.tsx"

export type UseActionPreviewOptions = {
  /** Default true. */
  enabled?: boolean | undefined
  /** Instead of the `DataLayer`'s: an agent's, from `useAgentSession`. */
  session?: Session | undefined
}

export type ActionPreviewState = {
  preview: ActionPreview | undefined
  isLoading: boolean
  /** Why there's no preview: the action declares none, the session can't run it, or its `preview` failed. */
  error: ServiceError | undefined
}

/**
 * What the action would change on `target` with `input`, nothing committed: its `preview`, checked like a run with the
 * layer's session (or `options.session`, an agent's). Off while `enabled` is false, as a confirm step that isn't open.
 */
export function useActionPreview(
  action: AnyAction,
  target: ActionTarget<unknown>,
  input?: unknown,
  options: UseActionPreviewOptions = {},
): ActionPreviewState {
  const layer = useDataLayer()
  const client = useQueryClient()
  const session = options.session ?? layer.session
  const enabled = options.enabled !== false
  const [binding] = useState(() =>
    createActionPreviewBinding(action, target, {
      client,
      input,
      enabled,
      session,
      autoStart: false,
    }),
  )
  const inputs: ActionPreviewBindingInputs = {
    action,
    target,
    input,
    enabled,
    session,
  }
  useEffect(() => layer.scope.register(binding.controller), [layer.scope, binding])
  useEffect(() => {
    binding.sync({
      action,
      target,
      input,
      enabled,
      session,
    })
  }, [binding, action, target, input, enabled, session])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  return binding.snapshotFor(inputs)
}

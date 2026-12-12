"use client"

import {
  ActionTargetKind,
  AppActionRefusedError,
  failedError,
  isRefusal,
  refusalReason,
  unavailableError,
  type AnyAction,
  type AnyResource,
  type ActionTarget,
} from "@eskais/app-sdk"
import { useAction, useAgentSession, useDataLayer, useLocalized } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo } from "react"

import { resourceAction, type ResourceActionHandle } from "@/components/ui/resource-primitive"
import {
  actionTargetProblem,
  resolveActionTarget,
  type ActionTargetContext,
} from "@/components/ui/resource-action-target"

const { Root: ActionRoot } = createParts(resourceAction, { root: "span" })

type ActionAgentProps = {
  action: AnyAction
  resource: AnyResource | undefined
  selection?: () => ActionTarget<unknown>
}

/**
 * The action for agents: a group named by its id (`customers.block`) whose `run({ target, input })` and `preview` take
 * `{ id }`, `{ ids }`, `"selection"` or nothing, as the `DataLayer`'s agent for the person (its grant and the app's
 * approval rules apply). It checks `can` on every row; a destructive one needs a person's approval; a target it can't
 * resolve fails the step with why. `preview` puts what it would change in the snapshot's `preview`.
 */
function ResourceActionAgent({ action: actionProp, resource, selection }: ActionAgentProps) {
  const { labels, errors, i18n } = useDataLayer()
  const session = useAgentSession()
  const action = useLocalized(actionProp)
  const client = useQueryClient()
  const state = useAction(action)
  const handle = useMemo<ResourceActionHandle>(() => {
    const targeting: ActionTargetContext = {
      action,
      resource,
      selection,
      client,
      layer: { session, errors, labels, i18n },
    }
    return {
      refusal: labels.refusal,
      gate: (raw) =>
        actionTargetProblem(raw, targeting) ??
        refusalReason(action.check({ kind: ActionTargetKind.none }, { session, notAllowed: labels.notAllowed })),
      async run(raw, input) {
        const target = await resolveActionTarget(raw, targeting)
        const allowed = action.check(target, { session, notAllowed: labels.notAllowed })
        if (isRefusal(allowed)) throw unavailableError(action.id, allowed.reason, labels.refusal)
        try {
          const result: unknown = await state.run(input, { target, session })
          return result
        } catch (error) {
          if (error instanceof AppActionRefusedError) throw error
          const failure = errors.classify(error)
          if (failure.cause instanceof AppActionRefusedError) throw failure.cause
          throw failedError(action.id, `${errors.text(failure, i18n, labels.errors)} (${failure.reason})`, error)
        }
      },
      previews: action.previews,
      async preview(raw, input) {
        const target = await resolveActionTarget(raw, targeting)
        return action.preview(target, await action.parseInput(input), { session })
      },
    }
  }, [action, resource, selection, client, session, labels, state, errors, i18n])
  return (
    <ActionRoot
      handle={handle}
      actionId={action.id}
      aria-label={action.id}
      data-slot="resource-action-agent"
      className="sr-only"
      {...(action.destructive ? { "data-agent-confirm": action.confirm?.description ?? action.label } : {})}
    />
  )
}

export { ResourceActionAgent }

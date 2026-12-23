"use client"

import { ActionRefusedError } from "@eskais/app-sdk"
import { actionTargetOf, checkAction, failedError } from "@eskais/app-sdk/blocks"
import { actionLabelsOf } from "@eskais/app-sdk"
import { AgentPolicy } from "@eskais/app-sdk"
import {
  ActionScope,
  TargetKind,
  DecisionKind,
  type ActionOn,
  type AnyAction,
  type AnyResource,
  type Decision,
} from "@eskais/app-sdk"
import { runAction } from "@eskais/app-sdk/blocks/react"
import { useAgentSession, useLabels } from "@eskais/app-sdk/react"
import { useDataLayer, useLocalized } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo } from "react"

import { resourceAction, type ResourceActionHandle } from "@/components/ui/resource-primitive"
import {
  actionTargetProblem,
  resolveActionTarget,
  type ActionTargetContext,
} from "@/components/ui/resource-action-target"

function decisionReason(decision: Decision): string | undefined {
  return decision.kind === DecisionKind.allowed ? undefined : decision.reason
}

// Perf: amounts and history's words load with an agent's first run or preview, so an action's button doesn't carry them.
const loadAgentInput = () => import("@/components/ui/resource-action-input")

const actionParts = /* @__PURE__ */ createParts(resourceAction, { root: "span" })

type ActionAgentProps = {
  action: AnyAction
  resource: AnyResource | undefined
  selection?: () => ActionOn<unknown>
}

/**
 * The action for agents: `run({ target, input })` and `preview` take `{ id }`, `{ ids }`, `"selection"` or nothing, as
 * the `DataLayer`'s agent for the person, its grant applied. It checks `can` on every row,
 * and a destructive one needs a person. Amounts in minor units are given and read as people see them.
 */
function ResourceActionAgent({ action: actionProp, resource, selection }: ActionAgentProps) {
  const { errors, locale, audit } = useDataLayer()
  const labels = useLabels(actionLabelsOf)
  const session = useAgentSession()
  const action = useLocalized(actionProp)
  const client = useQueryClient()
  const handle = useMemo<ResourceActionHandle>(() => {
    const targeting: ActionTargetContext = {
      action,
      resource,
      selection,
      client,
      layer: { session, errors, locale },
    }
    return {
      refusal: labels.refusal,
      // Spec: a row action is decided on the row it's run on, in `run`; with no row its check only waits for one.
      gate: (raw) =>
        actionTargetProblem(raw, targeting) ??
        (action.scope === ActionScope.global
          ? decisionReason(checkAction(action, { kind: TargetKind.none }, { session, notAllowed: labels.notAllowed }))
          : undefined),
      async run(raw, input) {
        const on = await resolveActionTarget(raw, targeting)
        const target = actionTargetOf(on)
        const allowed = checkAction(action, target, { session, notAllowed: labels.notAllowed })
        if (allowed.kind !== DecisionKind.allowed) throw new ActionRefusedError(action.id, allowed, labels.refusal)
        const row = target.kind === TargetKind.row ? target.row : undefined
        const { agentInput, seenRecord } = await loadAgentInput()
        const stored = await agentInput(action, input, { row, session, locale })
        const result = await runAction(
          client,
          action,
          { on, input: stored },
          {
            session,
            errors,
            audit,
            labels,
            locale,
          },
        )
        if (result.ok) return seenRecord(resource, result.value, session, { keepsUnnamed: true })
        if (result.error.cause instanceof ActionRefusedError) throw result.error.cause
        throw failedError(action.id, `${result.message} (${result.error.reason})`, result.error)
      },
    }
  }, [action, resource, selection, client, session, labels, errors, locale, audit])
  return (
    <actionParts.Root
      handle={handle}
      actionId={action.id}
      aria-label={action.id}
      className="sr-only"
      {...(action.agent === AgentPolicy.ask
        ? { "data-agent-confirm": action.confirm?.description ?? action.label }
        : {})}
      {...(action.agent === AgentPolicy.never ? { "data-agent-hidden": "" } : {})}
    />
  )
}

export { ResourceActionAgent }

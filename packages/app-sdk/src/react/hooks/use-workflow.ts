"use client"

import { useQueryClient } from "@tanstack/react-query"

import { ActionTargetKind } from "../../core/constants.ts"
import { isRefusal, unavailableError } from "../../core/refusal.ts"
import type { ToneName } from "../../resource/resource-types.ts"
import type { Values } from "../../values/values.ts"
import type { TransitionInputs, Workflow, WorkflowStep } from "../../workflow/workflow.ts"
import { useDataLayer } from "../data-layer.tsx"
import { runAction } from "./use-action.ts"

export type WorkflowState<T, V extends string> = {
  /** `undefined` without a row or with a value that isn't a state. */
  state: V | undefined
  label: string | undefined
  tone: ToneName | undefined
  /** The transitions that leave the state, each allowed or with why not, in the `DataLayer`'s locale. */
  steps: readonly WorkflowStep<T>[]
  /** @deprecated Use `steps`. */
  transitions: readonly WorkflowStep<T>[]
  /** Runs a transition by its name, refused first with the reason; no toast. */
  run(transition: string, input?: unknown): Promise<unknown>
}

export function useWorkflow<T, V extends string, Inputs extends TransitionInputs>(
  workflow: Workflow<T, V, Inputs>,
  row: T | undefined,
): WorkflowState<T, V> {
  const layer = useDataLayer()
  const { session, i18n, labels } = layer
  const client = useQueryClient()
  const local = workflow.in(i18n)
  const steps = row === undefined ? [] : local.steps(row, { session, notAllowed: labels.notAllowed })
  const state = row === undefined ? undefined : local.stateOf(row)
  return {
    state,
    label: state === undefined ? undefined : local.states.label(state),
    tone: state === undefined ? undefined : local.states.tone(state),
    steps,
    transitions: steps,
    run: (transition, input) => {
      const step = steps.find((entry) => entry.id === transition)
      if (!step || row === undefined)
        return Promise.reject(unavailableError(transition, labels.notAllowed, labels.refusal))
      if (isRefusal(step.allowed))
        return Promise.reject(unavailableError(step.action.id, step.allowed.reason, labels.refusal))
      return runAction(client, step.action, { kind: ActionTargetKind.row, row }, input, layer)
    },
  }
}

/** @deprecated Use `useLocalized(values)`. */
export function useValues<V extends string>(values: Values<V>): Values<V> {
  return values.in(useDataLayer().i18n)
}

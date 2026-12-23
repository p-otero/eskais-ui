"use client"

import { useQueryClient } from "@tanstack/react-query"

import { isAllowed, unavailableError, type ActionRefusedError } from "../../core/decision.ts"
import type { ToneName } from "../../resource/resource-types.ts"
import type {
  HidesOf,
  TransitionInputs,
  TransitionShapes,
  Workflow,
  WorkflowStep,
} from "../../workflow/workflow-types.ts"
import { useDataLayer } from "../data-layer.tsx"
import { runAction } from "../run-action.ts"
import type { InputOf } from "../../action/action-options.ts"
import type { ActionResult } from "../../action/action-result.ts"
import { failedRun } from "../../action/failed-run.ts"
import type { InputArgs } from "./use-action.ts"
import { actionLabelsOf } from "../../i18n/labels.ts"

export type WorkflowState<
  T,
  V extends string,
  Inputs extends TransitionInputs = Readonly<Record<V, void>>,
  Shapes extends TransitionShapes = Readonly<Record<never, never>>,
  H extends PropertyKey = never,
> = {
  /** `undefined` without a row or with a value that isn't a state. */
  state: V | undefined
  label: string | undefined
  tone: ToneName | undefined
  /** The transitions that leave the state, each allowed or with why not, in the `DataLayer`'s locale. */
  steps: readonly WorkflowStep<T, V, keyof Inputs & string>[]
  /** Runs a transition by its name through the one path, refused first with the reason; no toast. Never rejects. */
  run<Name extends keyof Inputs & string>(
    transition: Name,
    ...input: InputArgs<InputOf<Inputs[Name], HidesOf<Shapes, Name, H>>>
  ): Promise<ActionResult<unknown>>
}

export function useWorkflow<
  T,
  V extends string,
  Inputs extends TransitionInputs,
  Shapes extends TransitionShapes,
  H extends PropertyKey,
>(workflow: Workflow<T, V, Inputs, Shapes, H>, row: T | undefined): WorkflowState<T, V, Inputs, Shapes, H> {
  const layer = useDataLayer()
  const { session, locale } = layer
  const labels = actionLabelsOf(locale)
  const client = useQueryClient()
  const local = workflow.in(locale)
  const steps = row === undefined ? [] : local.steps(row, { session, notAllowed: labels.notAllowed })
  const state = row === undefined ? undefined : local.stateOf(row)
  const refused = (why: ActionRefusedError) =>
    Promise.resolve(failedRun<never>(why, layer.errors.classify(why), why.decision.reason))
  return {
    state,
    label: state === undefined ? undefined : local.states.label(state),
    tone: state === undefined ? undefined : local.states.tone(state),
    steps,
    run: (transition, ...[input]) => {
      const step = steps.find((entry) => entry.id === transition)
      if (!step || row === undefined) return refused(unavailableError(transition, labels.notAllowed, labels.refusal))
      if (!isAllowed(step.decision))
        return refused(unavailableError(step.action.id, step.decision.reason, labels.refusal))
      return runAction(client, step.action, { on: row, input }, layer)
    },
  }
}

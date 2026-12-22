"use client"

import { storedValues } from "@eskais/app-sdk/blocks"
import {
  ActionFailure,
  AgentPolicy,
  dataLabelsOf,
  type ActionTarget,
  type AnyAction,
  type ResolvedField,
} from "@eskais/app-sdk"
import { type ActionFormResult, type ActionFormState, useLabels } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"

import { useFormInstance } from "@/components/ui/form"
import { errorText } from "@/components/ui/form-context"
import { confirmText } from "@/components/ui/resource-action-confirm"
import { actionForm, type ActionFormHandle } from "@/components/ui/resource-action-form-primitive"
import { hiddenFromAgents, targetRow } from "@/components/ui/resource-kit"
import { isRecord } from "@/lib/narrow"

const { Root: ActionFormRoot } = createParts(actionForm, { root: "div" })

type Values = Record<string, unknown>

// Spec: a 202 or an answer `returns` can't read isn't a failure: the backend took the call, nothing to send again.
export const waits = (outcome: ActionFormResult<unknown, string | number>) =>
  !outcome.ok && (outcome.reason === ActionFailure.pending || outcome.reason === ActionFailure.unreadable)

type AgentProps = {
  action: AnyAction
  fields: readonly ResolvedField<Values>[]
  target: ActionTarget<unknown>
  form: ActionFormState<unknown, string | number>
  reason: string | undefined
  run: (values: Values) => Promise<ActionFormResult<unknown, string | number>>
  retry: () => Promise<ActionFormResult<unknown, string | number>>
}

function sentenceOf(outcome: ActionFormResult<unknown, string | number>) {
  if (outcome.partial !== undefined) return outcome.partial.message
  return outcome.ok || waits(outcome) ? outcome.message : undefined
}

export function ActionFormAgent({ action, fields, target, form, reason, run, retry }: AgentProps) {
  const instance = useFormInstance<Values>()
  const labels = useLabels(dataLabelsOf)
  const { issues } = useLabels(dataLabelsOf, action.options.resource)
  const settle = (outcome: ActionFormResult<unknown, string | number>) => {
    if (outcome.ok || outcome.partial !== undefined || waits(outcome)) return sentenceOf(outcome)
    for (const [name, message] of Object.entries(outcome.fields)) instance.setError(name, { type: "server", message })
    const why = [outcome.root, ...Object.values(outcome.fields)].filter((text) => text !== undefined).join(" ")
    throw new Error(`submit failed: ${why}`)
  }
  const handle: ActionFormHandle = {
    refusal: labels.refusal,
    gate: () => reason ?? (form.isPending ? labels.refusals.alreadyRunning : undefined),
    retryGate: () => (form.partial?.retryLabel === undefined ? labels.refusals.nothingToRetry : undefined),
    async submit(given) {
      const row = targetRow(target)
      const record = { ...(isRecord(row) ? row : {}), ...instance.getValues() }
      for (const [name, value] of Object.entries(storedValues(fields, given, record)))
        instance.setValue(name, value, { shouldDirty: true })
      if (!(await instance.trigger())) {
        const errors = fields.flatMap(({ key, label }) => {
          const { error } = instance.getFieldState(key)
          if (error === undefined) return []
          return [`${key}: ${errorText(error, key, label, issues)}`]
        })
        throw new Error(`submit failed: ${errors.join("; ")}`)
      }
      return settle(await run(instance.getValues()))
    },
    retry: async () => settle(await retry()),
  }
  return (
    <ActionFormRoot
      handle={handle}
      aria-label={action.labelFor(targetRow(target))}
      className="sr-only"
      {...(action.agent === AgentPolicy.ask ? { "data-agent-confirm": confirmText(action, target) } : {})}
      {...hiddenFromAgents(action)}
    />
  )
}

"use client"

import {
  type TransitionInputs,
  type TransitionShapes,
  type Workflow,
  type WorkflowStep,
} from "@eskais/app-sdk/features"
import { type Values } from "@eskais/app-sdk"
import { runActionNow, throwIfFailed } from "@eskais/app-sdk/react"
import { runsAtOnce } from "@eskais/app-sdk/blocks/react"
import { workflowLabelsOf } from "@eskais/app-sdk"
import { useDataLayer, useLabels, useLocalized } from "@eskais/app-sdk/react"
import { useWorkflow } from "@eskais/app-sdk/features/react"
import { useQueryClient } from "@tanstack/react-query"
import { ChevronDownIcon } from "lucide-react"
import { useState, type ComponentProps } from "react"

import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { ResourceActionMenuItem } from "@/components/ui/resource-action-menu-item"
import { ResourceActionButton, showNotice } from "@/components/ui/resource-actions"
import { toneOf } from "@/components/ui/resource-kit"
import { StatusPill } from "@/components/ui/status-pill"
import { cn } from "@/lib/utils"

type ValueBadgeProps<V extends string> = Omit<ComponentProps<typeof StatusPill>, "children" | "tone"> & {
  values: Values<V>
  value: string
}

/** One value of a `defineValues` as a pill, with its label in the `DataLayer`'s locale and its tone. */
function ValueBadge<V extends string>({ values, value, ...props }: ValueBadgeProps<V>) {
  const local = useLocalized(values)
  return (
    <StatusPill tone={toneOf(local.tone(value))} {...props}>
      {local.ownLabel(value) ?? value}
    </StatusPill>
  )
}

const StatusTransitions = { buttons: "buttons", menu: "menu", none: "none" } as const
type StatusTransitions = (typeof StatusTransitions)[keyof typeof StatusTransitions]

type StepsProps<T> = { steps: readonly WorkflowStep<T>[]; row: T }

function StatusButtons<T>({ steps, row }: StepsProps<T>) {
  return steps.map((step) => (
    <ResourceActionButton
      key={step.id}
      action={step.action}
      on={row}
      variant={step.destructive ? "destructive" : "outline"}
    />
  ))
}

function StatusMenu<T>({ steps, row }: StepsProps<T>) {
  const layer = useDataLayer()
  const labels = useLabels(workflowLabelsOf)
  const client = useQueryClient()
  const [running, setRunning] = useState<WorkflowStep<T> | null>(null)
  const select = (value: string) => {
    setRunning(steps.find((entry) => entry.id === value) ?? null)
  }
  const runNow = (step: WorkflowStep<T>) => () =>
    runActionNow(step.action, { on: row, client, layer, notify: showNotice }).then(throwIfFailed)
  return (
    <>
      <DropdownMenu
        onAction={(value) => {
          select(value)
        }}
      >
        <DropdownMenuTrigger size="sm">
          {labels.change}
          <ChevronDownIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {steps.map((step) => (
            <ResourceActionMenuItem
              key={step.id}
              {...(runsAtOnce(step.action) ? { run: runNow(step) } : { value: step.id })}
              reason={step.reason}
              destructive={step.destructive}
            >
              {step.label}
            </ResourceActionMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {running ? (
        <ResourceActionButton
          action={running.action}
          on={row}
          hideTrigger
          open
          onOpenChange={(open) => {
            if (!open) setRunning(null)
          }}
          onSuccess={() => {
            setRunning(null)
          }}
        />
      ) : null}
    </>
  )
}

type ResourceStatusProps<
  T,
  V extends string,
  Inputs extends TransitionInputs,
  Shapes extends TransitionShapes = Readonly<Record<never, never>>,
  H extends PropertyKey = never,
> = {
  workflow: Workflow<T, V, Inputs, Shapes, H>
  row: T
  /**
   * `StatusTransitions.buttons` (default): one per transition leaving the state; `menu`: one button that lists them;
   * `none`: the pill alone.
   */
  transitions?: StatusTransitions
  className?: string
}

/**
 * A record's status from its `defineWorkflow`: the state as a pill, then the transitions that leave it. Each runs
 * its action, behind a confirmation or a dialog for its input, and one the session can't run is off with why.
 */
function ResourceStatus<
  T,
  V extends string,
  Inputs extends TransitionInputs,
  Shapes extends TransitionShapes,
  H extends PropertyKey,
>({ workflow, row, transitions = StatusTransitions.buttons, className }: ResourceStatusProps<T, V, Inputs, Shapes, H>) {
  const { locale } = useDataLayer()
  const status = useWorkflow(workflow, row)
  const field = workflow.resource.in(locale).fieldLabel(workflow.field) ?? workflow.field
  const shown = transitions === StatusTransitions.none ? [] : status.steps
  return (
    <fieldset
      aria-label={field}
      data-slot="resource-status"
      className={cn("flex min-w-0 flex-wrap items-center gap-items", className)}
    >
      <StatusPill tone={toneOf(status.tone)}>{status.label}</StatusPill>
      {shown.length === 0 ? null : transitions === StatusTransitions.menu ? (
        <StatusMenu steps={shown} row={row} />
      ) : (
        <StatusButtons steps={shown} row={row} />
      )}
    </fieldset>
  )
}

export { ResourceStatus, StatusTransitions, ValueBadge }
export type { ResourceStatusProps, ValueBadgeProps }

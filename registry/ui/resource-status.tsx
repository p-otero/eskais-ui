"use client"

import { ActionTargetKind, type TransitionInputs, type Values, type Workflow, type WorkflowStep } from "@eskais/app-sdk"
import { useDataLayer, useValues, useWorkflow } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { ChevronDownIcon } from "lucide-react"
import { useState, type ComponentProps } from "react"

import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { ResourceActionMenuItem } from "@/components/ui/resource-action-menu-item"
import { ResourceActionButton, runActionNow, runsAtOnce } from "@/components/ui/resource-actions"
import { toneOf } from "@/components/ui/resource-kit"
import { StatusPill } from "@/components/ui/status-pill"
import { cn } from "@/lib/utils"

type ValueBadgeProps<V extends string> = Omit<ComponentProps<typeof StatusPill>, "children" | "tone"> & {
  values: Values<V>
  value: string
}

/** One value of a `defineValues` as a pill, with its label in the `DataLayer`'s locale and its tone. */
function ValueBadge<V extends string>({ values, value, ...props }: ValueBadgeProps<V>) {
  const local = useValues(values)
  return (
    <StatusPill tone={toneOf(local.tone(value))} {...props}>
      {local.label(value)}
    </StatusPill>
  )
}

const StatusTransitions = { buttons: "buttons", menu: "menu", none: "none" } as const
type StatusTransitions = (typeof StatusTransitions)[keyof typeof StatusTransitions]

type StepsProps<T> = { steps: readonly WorkflowStep<T>[]; row: T }

function StatusButtons<T>({ steps, row }: StepsProps<T>) {
  const target = { kind: ActionTargetKind.row, row } as const
  return steps.map((step) => (
    <ResourceActionButton
      key={step.id}
      action={step.action}
      target={target}
      variant={step.destructive ? "destructive" : "outline"}
    />
  ))
}

function StatusMenu<T>({ steps, row }: StepsProps<T>) {
  const { labels, session, i18n, errors } = useDataLayer()
  const client = useQueryClient()
  const [running, setRunning] = useState<WorkflowStep<T> | null>(null)
  const target = { kind: ActionTargetKind.row, row } as const
  const select = (value: string) => {
    setRunning(steps.find((entry) => entry.id === value) ?? null)
  }
  const runNow = (step: WorkflowStep<T>) => () =>
    runActionNow(client, step.action, target, { labels, session, i18n, errors })
  return (
    <>
      <DropdownMenu
        onAction={(value) => {
          select(value)
        }}
      >
        <DropdownMenuTrigger size="sm" data-slot="resource-status-menu">
          {labels.workflow.change}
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
          target={target}
          hideTrigger
          open
          onOpenChange={(open) => {
            if (!open) setRunning(null)
          }}
          onDone={() => {
            setRunning(null)
          }}
        />
      ) : null}
    </>
  )
}

type ResourceStatusProps<T, V extends string, Inputs extends TransitionInputs> = {
  workflow: Workflow<T, V, Inputs>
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
function ResourceStatus<T, V extends string, Inputs extends TransitionInputs>({
  workflow,
  row,
  transitions = StatusTransitions.buttons,
  className,
}: ResourceStatusProps<T, V, Inputs>) {
  const { i18n } = useDataLayer()
  const status = useWorkflow(workflow, row)
  const field = workflow.resource.in(i18n).fieldLabel(workflow.field) ?? workflow.field
  const shown = transitions === StatusTransitions.none ? [] : status.transitions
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

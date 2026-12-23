"use client"

import { ActionRefusedError } from "@eskais/app-sdk"
import { flowRefusalError, FlowStatus } from "@eskais/app-sdk/blocks"
import { dataLabelsOf, flowLabelsOf } from "@eskais/app-sdk"
import { DecisionKind, RefusalKind } from "@eskais/app-sdk"
import { type Flow, type FlowMove, type FlowRefusal, type FlowRun, type FlowSnapshot } from "@eskais/app-sdk/features"
import { useDataLayer, useLabels } from "@eskais/app-sdk/react"
import { useFlow } from "@eskais/app-sdk/features/react"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, useRef, useState, type ReactNode } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ConsentField } from "@/components/ui/resource-consent"
import { Form, FormActions, FormRootError, FormServerError, useFormInstance } from "@/components/ui/form"
import { resourceFlow, type ResourceFlowHandle } from "@/components/ui/resource-flow-primitive"
import { StepFormProgress } from "@/components/ui/step-form-progress"
import { StepDirection, useHeadingFocus } from "@/components/ui/use-step-form"
import { useResourceFlowSync } from "@/components/ui/use-resource-flow"
import { isRecord } from "@/lib/narrow"
import { cn } from "@/lib/utils"

const { Root: FlowRoot } = createParts(resourceFlow, { root: "div" })

type ResourceFlowProps<V> = {
  flow: Flow<V>
  /** Names the form and the group agents move it through. */
  label: string
  /** Each step's fields by its id, as `FormField`s; a step's consents follow them. */
  steps: Readonly<Partial<Record<string, ReactNode>>>
  /** What shows once the flow is complete, instead of the form. */
  completed?: ReactNode
  /** Keeps one person's progress apart from another's: their user id. */
  progressKey?: string
  headingLevel?: 2 | 3 | 4
  className?: string
}

function formError(move: FlowRefusal) {
  const fields = Object.fromEntries(move.issues.map((issue) => [issue.path, issue.message]))
  return new FormServerError(move.issues.length === 0 ? move.reason : "", fields)
}

type StepMove = { direction: typeof StepDirection.next | typeof StepDirection.back }

type ContentProps<V> = {
  flow: Flow<V>
  move: StepMove | null
  onMove: (move: StepMove) => void
  run: FlowRun<V>
  snapshot: FlowSnapshot<V>
  label: string
  steps: ResourceFlowProps<V>["steps"]
  headingLevel: 2 | 3 | 4
}

function ResourceFlowContent<V>({ flow, move, onMove, run, snapshot, label, steps, headingLevel }: ContentProps<V>) {
  const { localeCode: locale } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const flowLabels = useLabels(flowLabelsOf)
  const form = useFormInstance()
  const heading = useRef<HTMLHeadingElement>(null)
  const [restarted, setRestarted] = useState(0)
  const Heading = `h${headingLevel}` as const
  const current = snapshot.steps[snapshot.index]
  const consents = flow.options.steps.find((step) => step.id === snapshot.step)?.consents ?? []

  useResourceFlowSync(run, snapshot.resumed, restarted)
  useHeadingFocus(move, heading)

  const settle = (action: string) => (moved: FlowMove) => {
    if (moved === true) return run.getSnapshot().step
    for (const issue of moved.issues) form.setError(issue.path, { type: "flow", message: issue.message })
    throw flowRefusalError(action, moved)
  }
  const handle: ResourceFlowHandle = {
    next: () => run.next().then(settle(StepDirection.next)),
    back: () => settle(StepDirection.back)(run.back()),
    goTo: (step) =>
      typeof step === "string"
        ? run.goTo(step).then(settle("goTo"))
        : Promise.reject(
            new ActionRefusedError("goTo", {
              kind: DecisionKind.denied,
              code: RefusalKind.unavailable,
              reason: flowLabels.unknownStep(String(step)),
            }),
          ),
    complete: () => run.complete().then(settle("complete")),
  }
  const restart = () => {
    run.restart()
    setRestarted((count) => count + 1)
  }

  return (
    <FlowRoot handle={handle} flowId={flow.id} aria-label={label} className="flex min-w-0 flex-col gap-group">
      <StepFormProgress
        steps={snapshot.steps.map((step) => ({ id: step.id, title: step.label }))}
        current={snapshot.index}
        label={flowLabels.progress(snapshot.index + 1, snapshot.steps.length, locale)}
      />
      {snapshot.resumed === undefined ? null : (
        <Alert tone="info">
          <AlertDescription className="flex flex-wrap items-center gap-items">
            {flowLabels.resumed(snapshot.resumed, locale)}
            <Button size="sm" variant="ghost" data-agent-confirm={flowLabels.restart} onClick={restart}>
              {flowLabels.restart}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <section data-slot="resource-flow-step" aria-label={current?.label} className="flex min-w-0 flex-col gap-group">
        <div className="flex flex-col gap-inline">
          <Heading
            ref={heading}
            tabIndex={-1}
            data-slot="resource-flow-title"
            className="text-title-sm tracking-tight focus:outline-none"
          >
            {current?.label}
          </Heading>
          {current?.description === undefined ? null : (
            <p className="text-body-sm text-muted-foreground">{current.description}</p>
          )}
        </div>
        {steps[snapshot.step] ?? null}
        {consents.map((consent) => (
          <ConsentField key={consent.id} consent={consent} />
        ))}
      </section>
      <FormRootError />
      <FormActions
        labels={{ submit: snapshot.last ? flowLabels.finish : labels.next }}
        pending={snapshot.status === FlowStatus.checking}
        secondaryAction={
          snapshot.first ? null : (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                if (run.back() === true) onMove({ direction: StepDirection.back })
              }}
            >
              {labels.back}
            </Button>
          )
        }
      />
    </FlowRoot>
  )
}

/**
 * A `defineFlow` wizard: Next checks only the current step, Back keeps every value, progress resumes after a reload
 * and leaving asks first. Agents move it with `next`, `back`, `goTo` and `complete`, which fail with the reason a
 * step refused.
 */
function ResourceFlow<V>({
  flow,
  label,
  steps,
  completed,
  progressKey,
  headingLevel = 2,
  className,
}: ResourceFlowProps<V>) {
  const labels = useLabels(dataLabelsOf)
  const [move, setMove] = useState<StepMove | null>(null)
  const state = useFlow(flow, progressKey === undefined ? {} : { key: progressKey })
  const { run } = state
  const [defaultValues] = useState(() => {
    const values = run.getSnapshot().values
    return isRecord(values) ? values : {}
  })
  const schema = useMemo(() => flow.stepSchema(state.step), [flow, state.step])

  if (state.status === FlowStatus.completed) return <div className={className}>{completed ?? null}</div>

  const submit = async (values: Record<string, unknown>) => {
    run.changeFields(values)
    const last = run.getSnapshot().last
    const moved = last ? await run.complete() : await run.next()
    if (moved !== true) throw formError(moved)
    if (!last) setMove({ direction: StepDirection.next })
  }

  return (
    <Form
      schema={schema}
      defaultValues={defaultValues}
      onSubmit={submit}
      messages={labels.issues}
      label={label}
      className={cn("flex min-w-0 flex-col gap-group", className)}
    >
      <ResourceFlowContent
        flow={flow}
        move={move}
        onMove={setMove}
        run={run}
        snapshot={state}
        label={label}
        steps={steps}
        headingLevel={headingLevel}
      />
    </Form>
  )
}

export { ResourceFlow }
export type { ResourceFlowProps }

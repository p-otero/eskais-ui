"use client"

import {
  flowRefusalError,
  FlowStatus,
  unavailableError,
  type Flow,
  type FlowMove,
  type FlowRefusal,
  type FlowRun,
  type FlowSnapshot,
} from "@eskais/app-sdk"
import { useDataLayer, useFlow } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, useRef, useState, type ReactNode } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ConsentField } from "@/components/ui/resource-consent"
import { Form, FormActions, FormRootError, FormServerError, useFormInstance } from "@/components/ui/form"
import { resourceFlow, type ResourceFlowHandle } from "@/components/ui/resource-flow-primitive"
import { StepFormProgress } from "@/components/ui/step-form-progress"
import { useHeadingFocus } from "@/components/ui/use-step-form"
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

type StepMove = { direction: "next" | "back" }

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
  const { labels, locale } = useDataLayer()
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
    next: () => run.next().then(settle("next")),
    back: () => settle("back")(run.back()),
    goTo: (step) =>
      typeof step === "string"
        ? run.goTo(step).then(settle("goTo"))
        : Promise.reject(unavailableError("goTo", labels.flow.unknownStep(String(step)))),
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
        label={labels.flow.progress(snapshot.index + 1, snapshot.steps.length, locale)}
      />
      {snapshot.resumed === undefined ? null : (
        <Alert tone="info">
          <AlertDescription className="flex flex-wrap items-center gap-items">
            {labels.flow.resumed(snapshot.resumed, locale)}
            <Button size="sm" variant="ghost" data-agent-confirm={labels.flow.restart} onClick={restart}>
              {labels.flow.restart}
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
          <ConsentField key={consent.document} consent={consent} />
        ))}
      </section>
      <FormRootError />
      <FormActions
        submitLabel={snapshot.last ? labels.flow.finish : labels.next}
        pending={snapshot.status === FlowStatus.checking}
        secondaryAction={
          snapshot.first ? null : (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                if (run.back() === true) onMove({ direction: "back" })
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
 * A `defineFlow` wizard: the steps as an ordered progress list, one step's fields at a time with its consents, Next
 * checking only that step (its fields, consents and guard, whose refusal shows here), Back keeping every value, and
 * Finish running the flow's `onComplete`. Progress resumes after a reload, leaving asks first, and agents move it
 * with `next`, `back`, `goTo` and `complete`, which fail with the reason a step refused.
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
  const { labels } = useDataLayer()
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
    if (!last) setMove({ direction: "next" })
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

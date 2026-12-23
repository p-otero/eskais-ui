import { BotIcon, CheckIcon, HandIcon, RotateCcwIcon, XIcon } from "lucide-react"
import { useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleIcon, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { parseActionRefusal } from "@/lib/action-refusal"
import { isRecord } from "@/lib/narrow"
import { cn } from "@/lib/utils"

import { runScenario, scenarios, type RunnerStep, type ScenarioId, StepStatus, type ToolCall } from "./agent-scenarios"

const statusText: Record<StepStatus, string> = {
  running: "running",
  waiting: "waiting for you",
  done: "done",
  failed: "failed",
}

function StatusMark({ status }: { status: StepStatus }) {
  const tile = "flex size-5 shrink-0 items-center justify-center rounded-full [&_svg]:size-3"
  if (status === StepStatus.running) return <Spinner size="sm" className="m-1 shrink-0" />
  if (status === StepStatus.waiting)
    return (
      <span className={cn(tile, "bg-warning-soft text-warning-soft-foreground")}>
        <HandIcon />
      </span>
    )
  if (status === StepStatus.failed)
    return (
      <span className={cn(tile, "bg-destructive-soft text-destructive-soft-foreground")}>
        <XIcon strokeWidth={3} />
      </span>
    )
  return (
    <span className={cn(tile, "bg-success-soft text-success-soft-foreground")}>
      <CheckIcon strokeWidth={3} />
    </span>
  )
}

const json = (value: unknown) => JSON.stringify(value, null, 2)

const callText = (call: ToolCall) => `${call.tool}(${JSON.stringify(call.input)})`

const messageOf = (response: unknown) => {
  if (!isRecord(response)) return undefined
  if (typeof response.error === "string") return response.error
  return isRecord(response.error) && typeof response.error.message === "string" ? response.error.message : undefined
}

const errorOf = (response: unknown) => {
  const message = messageOf(response)
  return message === undefined ? undefined : (parseActionRefusal(message)?.text.trim() ?? message)
}

function Response({ label, text }: { label: string; text: string }) {
  return (
    <ScrollArea className="flex max-h-40 min-h-0 flex-col rounded-control border bg-muted">
      <ScrollAreaViewport
        tabIndex={0}
        aria-label={label}
        className="m-0 h-auto min-h-0 flex-1 px-inset-item py-inset-item font-mono text-caption whitespace-pre-wrap wrap-anywhere"
      >
        {text}
      </ScrollAreaViewport>
      <ScrollAreaScrollbar data-agent-hidden="" />
    </ScrollArea>
  )
}

function StepItem({ step, number }: { step: RunnerStep; number: number }) {
  const error = errorOf(step.response)
  return (
    <li
      data-status={step.status}
      aria-current={step.status === StepStatus.running || step.status === StepStatus.waiting ? "step" : undefined}
      className="flex flex-col gap-inline"
    >
      <div className="flex items-center gap-inline text-body-sm">
        <StatusMark status={step.status} />
        <span className="font-medium">
          {number}. {step.title}
        </span>
        <span className="ms-auto font-mono text-caption text-muted-foreground">{statusText[step.status]}</span>
      </div>
      <code className="font-mono text-caption wrap-anywhere text-muted-foreground">{callText(step.call)}</code>
      {step.status === StepStatus.waiting && step.asks !== undefined && (
        <p className="rounded-control border border-warning-border bg-warning-soft px-inset-item py-inset-item text-body-sm text-warning-soft-foreground">
          The step waits for you to approve or deny: {step.asks}
        </p>
      )}
      {error !== undefined && (
        <p
          data-slot="agent-runner-error"
          className="rounded-control border border-destructive-border bg-destructive-soft px-inset-item py-inset-item font-mono text-caption wrap-anywhere text-destructive-soft-foreground"
        >
          {error}
        </p>
      )}
      {step.response !== undefined && (
        <Response label={`Step ${String(number)}: the response`} text={json(step.response)} />
      )}
    </li>
  )
}

function announcementOf(steps: readonly RunnerStep[], finished: boolean) {
  const last = steps.at(-1)
  if (!last) return ""
  const position = `Step ${String(steps.length)}, ${last.title}: ${statusText[last.status]}.`
  const error = errorOf(last.response)
  const detail = last.status === StepStatus.waiting ? ` ${last.asks ?? ""}` : error === undefined ? "" : ` ${error}`
  return `${position}${detail}${finished ? " The agent finished." : ""}`
}

type AgentRunnerProps = {
  /** Puts the shop back as it loaded: its orders, role, language and page. */
  onReset: () => void
}

/**
 * A scripted agent that drives the demo through the page's own `snapshot`, `query` and `act`, showing each call and
 * the response as the tools return it. Steps an app asks a person about wait for the site's approval dialog.
 */
function AgentRunner({ onReset }: AgentRunnerProps) {
  const [running, setRunning] = useState<ScenarioId | null>(null)
  const [shownScenario, setShownScenario] = useState<ScenarioId | null>(null)
  const [steps, setSteps] = useState<readonly RunnerStep[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const current = useRef<AbortController | null>(null)
  const log = useRef<HTMLDivElement>(null)

  const followLatest = () => {
    const viewport = log.current
    if (!viewport) return
    const instant = matchMedia("(prefers-reduced-motion: reduce)").matches
    viewport.scrollTo({ top: viewport.scrollHeight, behavior: instant ? "instant" : "smooth" })
  }

  async function start(scenario: ScenarioId) {
    current.current?.abort()
    const controller = new AbortController()
    current.current = controller
    setRunning(scenario)
    setShownScenario(scenario)
    setSteps([])
    setProblem(null)
    try {
      await runScenario({
        scenario,
        signal: controller.signal,
        report: (index, step) => {
          if (controller.signal.aborted) return
          setSteps((previous) => [...previous.slice(0, index), step, ...previous.slice(index + 1)])
          requestAnimationFrame(followLatest)
        },
      })
    } catch (error) {
      if (!controller.signal.aborted) setProblem(error instanceof Error ? error.message : String(error))
    } finally {
      if (current.current === controller) {
        current.current = null
        setRunning(null)
      }
    }
  }

  function reset() {
    current.current?.abort()
    current.current = null
    setRunning(null)
    setShownScenario(null)
    setSteps([])
    setProblem(null)
    onReset()
  }

  const scenario = scenarios.find((entry) => entry.id === shownScenario)
  const finished = running === null && steps.length > 0

  return (
    <Collapsible
      render={(part) => <section {...part} data-slot="agent-runner" aria-label="Try it with an agent" />}
      className="rounded-surface border bg-card"
    >
      <div className="flex min-h-control items-center gap-items px-inset-item">
        <CollapsibleTrigger className="-ms-(--item-padding-x) gap-inline">
          <BotIcon />
          Try it with an agent
          <CollapsibleIcon />
        </CollapsibleTrigger>
        <span className="truncate text-body-sm text-muted-foreground narrow:hidden">
          A scripted agent runs the shop through this page&apos;s own agent tools.
        </span>
      </div>
      <CollapsiblePanel>
        <div className="flex flex-col gap-group border-t px-inset-item py-inset-item">
          <fieldset className="flex flex-wrap gap-items">
            <legend className="sr-only">Agent scenarios</legend>
            {scenarios.map((entry) => (
              <Button
                key={entry.id}
                size="sm"
                variant="outline"
                loading={running === entry.id}
                disabled={running !== null && running !== entry.id}
                aria-describedby={`agent-runner-${entry.id}`}
                onClick={() => void start(entry.id)}
              >
                {entry.label}
              </Button>
            ))}
            <Button
              size="sm"
              variant="ghost"
              data-agent-confirm="Puts the shop's orders, role, language and page back as they loaded."
              onClick={reset}
            >
              <RotateCcwIcon />
              Reset the demo
            </Button>
          </fieldset>
          <ul className="sr-only">
            {scenarios.map((entry) => (
              <li key={entry.id} id={`agent-runner-${entry.id}`}>
                {entry.summary}
              </li>
            ))}
          </ul>
          <p className="text-body-sm text-muted-foreground">
            {scenario?.summary ??
              "Each run reads the page, then calls the same snapshot, query and act an agent in your browser gets through WebMCP. Nothing is faked: a refusal is the tool's own answer, and an approval waits for you."}
          </p>
          <output aria-live="polite" className="sr-only">
            {problem ?? announcementOf(steps, finished)}
          </output>
          {steps.length > 0 && (
            <ScrollArea data-agent-hidden="" className="flex max-h-96 min-h-0 flex-col">
              <ScrollAreaViewport
                ref={log}
                tabIndex={0}
                render={(part) => <ol {...part} aria-label="What the agent did" />}
                className="m-0 flex h-auto min-h-0 flex-1 flex-col gap-group"
              >
                {steps.map((step, index) => (
                  <StepItem key={`${step.title}-${String(index)}`} step={step} number={index + 1} />
                ))}
              </ScrollAreaViewport>
              <ScrollAreaScrollbar />
            </ScrollArea>
          )}
          {problem !== null && (
            <p className="rounded-control border border-destructive-border bg-destructive-soft px-inset-item py-inset-item text-body-sm text-destructive-soft-foreground">
              The agent stopped: {problem}
            </p>
          )}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  )
}

export { AgentRunner }

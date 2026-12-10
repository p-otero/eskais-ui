import { ArrowRightIcon, BotIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { ButtonLink } from "@/components/ui/button-link"
import { CodeBlock } from "@/components/ui/code-block"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Hero } from "@/components/ui/hero"
import { Meter, MeterLabel, MeterTrack, MeterValue } from "@/components/ui/meter"
import { Select } from "@/components/ui/select"
import { StageTrack } from "@/components/ui/stage-track"
import { StatusPill } from "@/components/ui/status-pill"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs"
import { TaskCard } from "@/components/ui/task-card"
import type { TaskView } from "@/lib/agent-task-types"

import { GENERATED_AT, sampleStages, sampleTasks } from "../examples/fixtures"
import { usePackageManager } from "../hooks/use-package-manager"
import { shadcnAdd } from "../package-manager"
import { followTo } from "../router"
import { PreviewScope } from "./preview-scope"

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const proposal = sampleTasks.find((task) => task.id === "T-011") ?? sampleTasks[0]!

const reviewers = [
  { value: "anyone", label: "Anyone on the team" },
  { value: "owner", label: "The code owner" },
  { value: "two", label: "Two reviewers" },
]

function Review() {
  const [task, setTask] = useState<TaskView>(proposal)
  const decide = (status: TaskView["status"]) =>
    setTask((current) => ({ ...current, status, decisionNeeded: undefined }))
  return (
    <div className="flex flex-col gap-items">
      <TaskCard
        task={task}
        mode="live"
        now={GENERATED_AT}
        locale="en-US"
        timeZone="UTC"
        stages={sampleStages}
        onApproveProposal={async () => {
          await wait(700)
          decide("todo")
        }}
        onRejectProposal={async () => {
          await wait(500)
          decide("cancelled")
        }}
      />
      <p
        className="flex min-h-control-sm flex-wrap items-center gap-inline text-caption text-muted-foreground"
        aria-live="polite"
      >
        {task.status === "proposed"
          ? "Approve or reject the agent's proposal. An agent pressing the same button waits for you too."
          : `Moved to ${task.status === "todo" ? "To do" : "Cancelled"}.`}
        {task.status !== "proposed" && (
          <Button variant="link" size="sm" className="h-auto px-0" onClick={() => setTask(proposal)}>
            Reset the demo
          </Button>
        )}
      </p>
    </div>
  )
}

function Health() {
  return (
    <div className="flex flex-col gap-group">
      <StageTrack aria-label="Release stage" stages={sampleStages} current="staging" />
      <Meter value={72} tone="success">
        <MeterLabel>Checks passing</MeterLabel>
        <MeterValue />
        <MeterTrack />
      </Meter>
      <Meter value={91} tone="warning">
        <MeterLabel>Build minutes used</MeterLabel>
        <MeterValue />
        <MeterTrack />
      </Meter>
    </div>
  )
}

function Policy() {
  return (
    <div className="flex flex-col gap-group">
      <Field>
        <Switch defaultChecked />
        <FieldLabel>Agents may open pull requests</FieldLabel>
      </Field>
      <Field>
        <Switch />
        <FieldLabel>Agents may merge without review</FieldLabel>
      </Field>
      <Field>
        <FieldLabel>Who approves a merge</FieldLabel>
        <Select options={reviewers} defaultValue="owner" />
        <FieldDescription>Agents read this setting by its label, like a person does.</FieldDescription>
      </Field>
    </div>
  )
}

function Workspace() {
  return (
    <PreviewScope>
      <section
        aria-label="Live workspace"
        className="flex flex-col gap-group rounded-surface border bg-card p-inset-surface shadow-surface"
      >
        <header className="flex items-center justify-between gap-items">
          <span className="flex items-center gap-inline text-title-sm">
            <BotIcon className="size-5 text-muted-foreground" />
            Release 2.4
          </span>
          <StatusPill tone="info" dot pulse>
            Agent working
          </StatusPill>
        </header>
        <Tabs defaultValue="review" className="flex flex-col gap-group">
          <TabsList aria-label="Workspace view" className="w-fit">
            <TabsIndicator />
            <TabsTab value="review">Review</TabsTab>
            <TabsTab value="health">Health</TabsTab>
            <TabsTab value="policy">Policy</TabsTab>
          </TabsList>
          <TabsPanel value="review" keepMounted>
            <Review />
          </TabsPanel>
          <TabsPanel value="health">
            <Health />
          </TabsPanel>
          <TabsPanel value="policy">
            <Policy />
          </TabsPanel>
        </Tabs>
      </section>
    </PreviewScope>
  )
}

function SiteHero() {
  const manager = usePackageManager()
  return (
    <Hero
      decoration="glow"
      eyebrow={
        <>
          <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
          Built on Vercel UI SDK · installed with shadcn
        </>
      }
      title="React components people"
      titleMuted="and their agents can operate."
      titleBreak={false}
      description="Eskais UI is an accessible, themeable registry where every control is a UI SDK part: keyboard, focus and ARIA built in, and an agent can read the page and act on it, with a person approving anything that can't be undone. App SDK turns your data into whole screens."
      actions={
        <>
          <ButtonLink size="lg" className="group" {...followTo("/docs/installation")}>
            Get started
            <ArrowRightIcon className="transition-transform rtl:-scale-x-100 duration-micro ease-standard group-hover:translate-x-0.5" />
          </ButtonLink>
          <ButtonLink size="lg" variant="outline" {...followTo("/docs/components")}>
            Browse components
          </ButtonLink>
          <CodeBlock
            code={shadcnAdd(manager, "@eskais/agent-task-board")}
            language="bash"
            wrap
            aria-label="Install command"
            className="w-full max-w-md basis-full text-start"
          />
        </>
      }
      aside={<Workspace />}
    />
  )
}

export { SiteHero }

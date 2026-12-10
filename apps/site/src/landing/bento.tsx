import {
  CalendarIcon,
  CircleCheckIcon,
  CircleExclamationPointIcon,
  ClockIcon,
  CopyIcon,
  GitPullRequestIcon,
  InfoIcon,
  PaperclipIcon,
  SearchIcon,
  TagIcon,
  TriangleExclamationPointIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react"
import { lazy, useState } from "react"
import { z } from "zod"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Bento, BentoTile } from "@/components/ui/bento"
import { Field, FieldLabel } from "@/components/ui/field"
import { Form, FormActions, FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { IconTile, List, ListItem } from "@/components/ui/list-item"
import { SectionHeading } from "@/components/ui/section-heading"
import { Select } from "@/components/ui/select"
import { StageTrack, type Stage } from "@/components/ui/stage-track"
import { StatusDot } from "@/components/ui/status-pill"
import { toast } from "@/components/ui/toast"
import { tones, type Tone } from "@/lib/tone"
import { cn } from "@/lib/utils"

import { agent } from "../agent"
import { followTo } from "../router"
import { Deferred } from "./deferred"
import { PreviewScope } from "./preview-scope"

const LiveEditor = lazy(() => import("./live-editor"))
const LiveChart = lazy(() => import("./live-chart"))

type Step = { id: number; text: string; tone: Tone }

function AgentCard() {
  const [steps, setSteps] = useState<Step[]>([])
  const [archived, setArchived] = useState(false)
  const log = (text: string, tone: Tone = "neutral") =>
    setSteps((list) => [...list, { id: list.length + 1, text, tone }])

  async function runAgent() {
    setSteps([])
    setArchived(false)
    const seen = agent
      .snapshot()
      .filter((entry) => entry.label === "Workspace name" || entry.label === "Archive workspace")
    log(`Reads the page: finds ${seen.map((entry) => `${entry.component} "${entry.label}"`).join(" and ")}.`)
    const rename = await agent.act({ steps: [{ ref: "Workspace name", action: "setValue", args: ["Apollo (old)"] }] })
    log(rename.ok ? 'Sets Workspace name to "Apollo (old)".' : `Couldn't rename: ${rename.error?.message}`, "info")
    log("Presses Archive workspace. It carries data-agent-confirm, so it asks you first.", "warning")
    const press = await agent.act({ steps: [{ ref: "Archive workspace", action: "press" }] })
    if (press.ok) log("You approved: the workspace is archived.", "success")
    else log(`You denied it: ${press.error?.message ?? "refused"}.`, "destructive")
  }

  return (
    <BentoTile
      eyebrow="Agents, with approval"
      title="Agents operate the UI. People approve."
      description="An agent reads the same parts a person uses, by their accessible names. Destructive actions carry data-agent-confirm and wait for you."
      span={3}
    >
      <div className="flex flex-col gap-items rounded-surface border bg-background px-inset-item py-inset-item">
        <Field>
          <FieldLabel>Workspace name</FieldLabel>
          <Input defaultValue="Apollo" />
        </Field>
        <div className="flex flex-wrap items-center gap-items">
          <Button
            variant="destructive"
            size="sm"
            data-agent-confirm="Archives the Apollo workspace for everyone"
            onClick={() => {
              setArchived(true)
              toast.success("Workspace archived")
            }}
          >
            Archive workspace
          </Button>
          {archived && <Badge tone="neutral">Archived</Badge>}
        </div>
      </div>
      <Button variant="outline" onClick={runAgent} pendingAnnouncement="The agent is working">
        Run agent
      </Button>
      <ol aria-label="Agent steps" aria-live="polite" className="flex flex-col gap-inline text-body-sm">
        {steps.length === 0 && <li className="text-muted-foreground">The agent's steps show up here.</li>}
        {steps.map((step) => (
          <li key={step.id} className="flex items-start gap-inline">
            <StatusDot tone={step.tone} label={step.tone} className="mt-1.5" />
            <span>{step.text}</span>
          </li>
        ))}
      </ol>
    </BentoTile>
  )
}

const teamSchema = z.object({
  name: z.string().min(2),
  role: z
    .string()
    .nullable()
    .refine((value) => value !== null, "Choose a role."),
})

const roles = [
  { value: "admin", label: "Admin" },
  { value: "member", label: "Member" },
  { value: "viewer", label: "Viewer" },
]

const lineCounts = [
  { label: "Form and FormField", lines: 49, className: "w-2/5 bg-primary" },
  { label: "react-hook-form by hand", lines: 123, className: "w-full bg-series-remaining" },
]

function FormsCard() {
  return (
    <BentoTile
      eyebrow="Forms"
      title="Validation, errors and focus in 49 lines"
      description="Form on react-hook-form with any Standard Schema. Controls bind by name, server errors land on their fields, focus goes to the first problem."
      span={4}
    >
      <div className="grid grid-cols-2 gap-group max-md:grid-cols-1">
        <Form
          schema={teamSchema}
          defaultValues={{ name: "", role: null }}
          label="Invite a teammate"
          onSubmit={async (values) => {
            await new Promise((resolve) => setTimeout(resolve, 600))
            toast.success(`Invited ${values.name}`)
          }}
        >
          <FormField name="name" label="Name" required>
            <Input placeholder="Grace Hopper" />
          </FormField>
          <FormField name="role" label="Role" required>
            <Select options={roles} placeholder="Choose a role" />
          </FormField>
          <FormActions submitLabel="Invite" pendingLabel="Sending the invite" />
        </Form>
        <div className="flex flex-col justify-center gap-group">
          <p className="text-body-sm text-muted-foreground">
            The same invite form, with labels, descriptions, errors, pending state and focus management:
          </p>
          {lineCounts.map((row) => (
            <div key={row.label} className="flex flex-col gap-inline">
              <div className="flex items-baseline justify-between gap-items text-body-sm">
                <span>{row.label}</span>
                <span className="font-mono text-caption">{row.lines} lines</span>
              </div>
              <div className="h-2 rounded-full bg-muted" aria-hidden="true">
                <div className={cn("h-full rounded-full", row.className)} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </BentoTile>
  )
}

const toneMeaning: Record<Tone, string> = {
  neutral: "Draft, queued",
  info: "In progress",
  success: "Done, healthy",
  warning: "Needs attention",
  destructive: "Failed, blocked",
  violet: "A category",
}

function ToneCard() {
  return (
    <BentoTile
      eyebrow="Tone"
      title="Six words for status"
      description="Badge, Alert, StatusPill, Progress and Toast share one vocabulary, each with soft fills that hold 4.5:1."
      span={2}
    >
      <ul className="flex flex-col gap-inline">
        {tones.map((tone) => (
          <li key={tone} className="flex items-center justify-between gap-items">
            <Badge tone={tone}>{tone}</Badge>
            <span className="text-caption text-muted-foreground">{toneMeaning[tone]}</span>
          </li>
        ))}
      </ul>
    </BentoTile>
  )
}

function EditorCard() {
  return (
    <BentoTile
      eyebrow="Editor"
      title="Markdown, live"
      description="CodeMirror 6 with a Typora-like preview: marks show only while the caret is inside them. The value stays plain Markdown."
      span={3}
    >
      <Deferred className="h-76">
        <LiveEditor />
      </Deferred>
    </BentoTile>
  )
}

function ChartCard() {
  return (
    <BentoTile
      eyebrow="Charts"
      title="Recharts on theme tokens"
      description="Series colours follow the palette and mode, meaningful series use their own tokens, and every chart has a data table."
      span={6}
    >
      <Deferred className="h-56">
        <LiveChart />
      </Deferred>
    </BentoTile>
  )
}

const pipeline: Stage[] = [
  { id: "branch", label: "Branch" },
  { id: "pr", label: "Pull request" },
  { id: "dev", label: "In Dev", tone: "info" },
  { id: "staging", label: "In Staging", tone: "warning" },
  { id: "prod", label: "In Prod", tone: "success" },
]

const changes = [
  { id: "ENG-412", title: "Retry webhook deliveries with backoff", stage: "prod", tone: "success" as Tone },
  { id: "ENG-398", title: "Paginate the audit log export", stage: "staging", tone: "warning" as Tone },
  { id: "ENG-371", title: "Show seat usage on the billing page", stage: "dev", tone: "info" as Tone },
]

function PipelineCard() {
  const [selected, setSelected] = useState("ENG-398")
  const current = changes.find((change) => change.id === selected) ?? changes[0]!
  return (
    <BentoTile
      eyebrow="StageTrack + ListItem"
      title="Where every change is"
      description="Dense rows that select with one tab stop, and a pipeline whose markers never rely on colour alone."
      span={4}
    >
      <div className="grid grid-cols-2 items-start gap-section max-lg:grid-cols-1">
        <List aria-label="Changes">
          {changes.map((change) => (
            <ListItem
              key={change.id}
              id={change.id}
              title={change.title}
              leading={
                <IconTile tone={change.tone}>
                  <GitPullRequestIcon />
                </IconTile>
              }
              subtitle={<span className="font-mono">{change.id}</span>}
              status={
                <StageTrack
                  aria-label={`Stage of ${change.title}`}
                  stages={pipeline}
                  current={change.stage}
                  variant="pill"
                />
              }
              selected={selected === change.id}
              onSelect={() => setSelected(change.id)}
            />
          ))}
        </List>
        <div className="flex min-w-0 flex-col gap-group rounded-surface border bg-background p-inset-surface">
          <p className="text-title-sm">{current.title}</p>
          <StageTrack aria-label={`Pipeline of ${current.title}`} stages={pipeline} current={current.stage} />
        </div>
      </div>
    </BentoTile>
  )
}

const iconSamples: [LucideIcon, Tone][] = [
  [CircleCheckIcon, "success"],
  [InfoIcon, "info"],
  [TriangleExclamationPointIcon, "warning"],
  [CircleExclamationPointIcon, "destructive"],
  [TagIcon, "violet"],
  [ClockIcon, "neutral"],
  [GitPullRequestIcon, "info"],
  [ZapIcon, "warning"],
  [SearchIcon, "neutral"],
  [CopyIcon, "neutral"],
  [CalendarIcon, "violet"],
  [PaperclipIcon, "success"],
]

const { href, onFollow } = followTo("/docs/icons")
const iconsLink = { href, onFollow }

function IconsCard() {
  return (
    <BentoTile
      eyebrow="Icons"
      title="lucide-react, by name"
      description="Imported the way shadcn does, sized by their control, coloured by tone, and hidden from screen readers and agents unless they mean something."
      span={2}
      {...iconsLink}
    >
      <ul aria-label="Icons in tones" className="mt-auto grid grid-cols-4 gap-items">
        {iconSamples.map(([Glyph, tone], index) => (
          // oxlint-disable-next-line react/no-array-index-key -- a fixed sample where an icon can repeat
          <li key={index} className="flex">
            <IconTile tone={tone} className="aspect-square size-auto w-full [&_svg]:size-5">
              <Glyph />
            </IconTile>
          </li>
        ))}
      </ul>
    </BentoTile>
  )
}

function Features() {
  return (
    <section aria-labelledby="features-title" className="flex flex-col gap-section py-section">
      <SectionHeading
        headingId="features-title"
        eyebrow="Live, not screenshots"
        title="Every tile below is the registry, running."
      />
      <PreviewScope>
        <Bento columns={6}>
          <AgentCard />
          <EditorCard />
          <FormsCard />
          <ToneCard />
          <IconsCard />
          <PipelineCard />
          <ChartCard />
        </Bento>
      </PreviewScope>
    </section>
  )
}

export { Features }

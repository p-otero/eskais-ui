import { GitPullRequestIcon } from "lucide-react"
import { lazy, useState } from "react"
import { z } from "zod"

import { Badge } from "@/components/ui/badge"
import { Bento, BentoTile } from "@/components/ui/bento"
import { Form, FormActions, FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { IconTile, List, ListItem } from "@/components/ui/list-item"
import { Select } from "@/components/ui/select"
import { StageTrack, type Stage } from "@/components/ui/stage-track"
import { toast } from "@/components/ui/toast"
import { tones, type Tone } from "@/lib/tone"
import { cn } from "@/lib/utils"

import { Deferred } from "./deferred"
import { LandingSection } from "./landing-section"
import { PreviewScope } from "./preview-scope"

const LiveEditor = lazy(() => import("./live-editor"))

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
  {
    label: "react-hook-form by hand",
    lines: 123,
    className: "w-full bg-series-remaining",
  },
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
          <FormActions labels={{ submit: "Invite", pending: "Sending the invite" }} />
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
      span={2}
    >
      <Deferred className="h-64">
        <LiveEditor />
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
  {
    id: "ENG-412",
    title: "Retry webhook deliveries with backoff",
    stage: "prod",
    tone: "success" as Tone,
  },
  {
    id: "ENG-398",
    title: "Paginate the audit log export",
    stage: "staging",
    tone: "warning" as Tone,
  },
  {
    id: "ENG-371",
    title: "Show seat usage on the billing page",
    stage: "dev",
    tone: "info" as Tone,
  },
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

function Features() {
  return (
    <LandingSection id="features" title="Details you'd otherwise build yourself.">
      <PreviewScope>
        <Bento columns={6}>
          <FormsCard />
          <ToneCard />
          <EditorCard />
          <PipelineCard />
        </Bento>
      </PreviewScope>
    </LandingSection>
  )
}

export { Features }

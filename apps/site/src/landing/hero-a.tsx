import { CopyIcon, PauseIcon, RocketIcon, ShieldCheckIcon, SquareIcon, StepForwardIcon } from "lucide-react"
import { useState } from "react"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { ButtonLink } from "@/components/ui/button-link"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { CodeBlock } from "@/components/ui/code-block"
import { Field, FieldLabel } from "@/components/ui/field"
import { Floating, FloatingContent } from "@/components/ui/floating"
import { LiquidLens } from "@/components/ui/liquid-lens"
import { Meter, MeterLabel, MeterRing } from "@/components/ui/meter"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { StatusPill } from "@/components/ui/status-pill"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"

import { usePageRadius } from "../hooks/use-hero-variant"
import { usePackageManager } from "../hooks/use-package-manager"
import { shadcnAdd } from "../package-manager"
import { followTo } from "../router"
import { AppearanceBar } from "./appearance-bar"
import { copySetupPrompt } from "./quick-start"

const Range = { day: "day", week: "week", month: "month" } as const
type Range = (typeof Range)[keyof typeof Range]

function DeployCard() {
  const [canary, setCanary] = useState(true)
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle headingLevel={3}>Deploy to production</CardTitle>
        <CardDescription>Release 2.4 passed every check.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-group">
        <Field>
          <Switch checked={canary} onCheckedChange={setCanary} />
          <FieldLabel>Canary first</FieldLabel>
        </Field>
        <Field>
          <Switch defaultChecked />
          <FieldLabel>Notify the team</FieldLabel>
        </Field>
        <Button
          data-agent-confirm="Deploys release 2.4 to every customer"
          onClick={() => toast.success(canary ? "Canary deploy started" : "Deploy started")}
        >
          <RocketIcon />
          Deploy
        </Button>
      </CardContent>
    </Card>
  )
}

function Stage() {
  const [range, setRange] = useState<Range>(Range.week)
  const radius = usePageRadius()
  return (
    <div
      data-slot="landing-stage"
      data-theme="liquid"
      data-radius={radius}
      className="relative isolate overflow-hidden rounded-surface border pb-24 narrow:pb-28"
    >
      <LiquidLens />
      <div className="grid grid-cols-3 items-center gap-section p-section max-lg:grid-cols-1 max-lg:justify-items-center">
        <div className="flex flex-col items-end gap-group max-lg:items-center">
          <SegmentedControl<Range> aria-label="Range" value={range} onValueChange={(next) => next && setRange(next)}>
            <SegmentedControlIndicator />
            <SegmentedControlItem value={Range.day}>Day</SegmentedControlItem>
            <SegmentedControlItem value={Range.week}>Week</SegmentedControlItem>
            <SegmentedControlItem value={Range.month}>Month</SegmentedControlItem>
          </SegmentedControl>
          <Card className="w-full max-w-60">
            <CardContent className="flex items-center gap-group">
              <Meter variant="ring" value={range === Range.day ? 42 : range === Range.week ? 76 : 91} tone="success">
                <MeterRing />
                <MeterLabel className="sr-only">Checks passing</MeterLabel>
              </Meter>
              <div className="flex flex-col gap-inline">
                <span className="text-title-sm">Checks passing</span>
                <span className="text-caption text-muted-foreground">This {range}</span>
              </div>
            </CardContent>
          </Card>
        </div>
        <DeployCard />
        <div className="flex flex-col items-start gap-group max-lg:items-center">
          <Card className="w-full max-w-64">
            <CardContent className="flex flex-col gap-items">
              <div className="flex items-center gap-items">
                <Avatar size="sm">
                  <AvatarFallback>AT</AvatarFallback>
                </Avatar>
                <span className="text-body-sm font-medium">Atlas, an agent</span>
              </div>
              <p className="text-body-sm text-muted-foreground">
                Pressed <strong className="text-foreground">Deploy</strong>. Waiting for your approval.
              </p>
              <StatusPill tone="warning" dot pulse>
                Needs you
              </StatusPill>
            </CardContent>
          </Card>
          <StatusPill tone="success" dot>
            <ShieldCheckIcon />
            Every control is a UI SDK part
          </StatusPill>
        </div>
      </div>
      <Floating side="bottom" align="center" strategy="absolute">
        <FloatingContent>
          <Button variant="ghost" size="icon" aria-label="Pause the agent">
            <PauseIcon />
          </Button>
          <Button variant="secondary" size="icon" aria-label="Run the next step">
            <StepForwardIcon />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Stop the agent">
            <SquareIcon />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Copy the run's link">
            <CopyIcon />
          </Button>
        </FloatingContent>
      </Floating>
    </div>
  )
}

function HeroA() {
  const manager = usePackageManager()
  return (
    <section aria-labelledby="hero-a-title" className="flex flex-col gap-section py-section">
      <div className="flex flex-col items-center gap-group text-center">
        <p className="flex items-center gap-inline rounded-control border bg-card px-inset-chip py-inset-chip text-caption text-muted-foreground">
          Built on Vercel UI SDK · installed with shadcn
        </p>
        <h1
          id="hero-a-title"
          className="max-w-5xl text-5xl leading-none font-semibold tracking-tighter text-balance md:text-7xl xl:text-8xl"
        >
          Components people <span className="text-muted-foreground">and their agents can operate.</span>
        </h1>
        <p className="max-w-2xl text-body text-pretty text-muted-foreground md:text-lg/7">
          Accessible React components on UI SDK, in any density, radius, palette or glass, and App SDK to turn your data
          into whole screens.
        </p>
        <div className="flex flex-wrap justify-center gap-items">
          <Button size="lg" onClick={copySetupPrompt}>
            <CopyIcon />
            Copy setup prompt
          </Button>
          <ButtonLink size="lg" variant="outline" {...followTo("/docs/components")}>
            Browse components
          </ButtonLink>
        </div>
        <CodeBlock
          code={shadcnAdd(manager, "@eskais/agent-task-board")}
          language="bash"
          wrap
          aria-label="Install command"
          className="w-full max-w-md text-start"
        />
      </div>
      <div className="flex flex-col gap-items">
        <AppearanceBar className="justify-center" />
        <Stage />
      </div>
    </section>
  )
}

export { HeroA }

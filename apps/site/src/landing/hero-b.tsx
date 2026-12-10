import { ArrowRightIcon, CopyIcon } from "lucide-react"
import { lazy, useState, type ComponentType } from "react"

import { Button } from "@/components/ui/button"
import { ButtonLink } from "@/components/ui/button-link"
import { Code, CodeBlock } from "@/components/ui/code-block"
import { Link } from "@/components/ui/link"
import { TaskCard } from "@/components/ui/task-card"
import { toast } from "@/components/ui/toast"
import type { TaskView } from "@/lib/agent-task-types"
import { cn } from "@/lib/utils"

import { categories, slug } from "../content/categories"
import { GENERATED_AT, sampleStages, sampleTasks } from "../examples/fixtures"
import { usePackageManager } from "../hooks/use-package-manager"
import { shadcnAdd } from "../package-manager"
import { followTo, linkTo } from "../router"
import { Deferred } from "./deferred"
import { setupPrompt } from "./quick-start"

const proposal = sampleTasks.find((task) => task.id === "T-011") ?? sampleTasks[0]!
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function Callout({ label, className }: { label: string; className: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute flex items-center gap-inline font-mono text-caption whitespace-nowrap text-link max-xl:hidden",
        className,
      )}
    >
      <span className="h-px w-8 border-t border-dashed border-current" />
      {label}
    </span>
  )
}

function Blueprint() {
  const [task, setTask] = useState<TaskView>(proposal)
  const decide = (status: TaskView["status"]) =>
    setTask((current) => ({ ...current, status, decisionNeeded: undefined }))
  return (
    <div className="relative isolate flex flex-1 flex-col justify-center gap-group px-section py-section">
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-grid-lines" />
      <div className="flex items-center justify-between font-mono text-caption tracking-meta text-muted-foreground uppercase">
        <span>TaskCard · live</span>
        <span>{task.status === "proposed" ? "waits for a person" : `moved to ${task.status}`}</span>
      </div>
      <div className="relative w-full max-w-md self-center xl:self-start">
        <div className="border border-dashed border-link p-inline">
          <TaskCard
            task={task}
            mode="live"
            now={GENERATED_AT}
            locale="en-US"
            timeZone="UTC"
            stages={sampleStages}
            onApproveProposal={async () => {
              await wait(600)
              decide("todo")
            }}
            onRejectProposal={async () => {
              await wait(400)
              decide("cancelled")
            }}
          />
        </div>
        <Callout label='button "Approve"' className="start-full top-3/4 ms-inline" />
        <Callout label="data-agent-confirm" className="start-full top-1/2 ms-inline" />
        <Callout label="action · press" className="start-full top-1/4 ms-inline" />
      </div>
      {task.status !== "proposed" && (
        <Button variant="link" size="sm" className="self-center" onClick={() => setTask(proposal)}>
          Reset the demo
        </Button>
      )}
    </div>
  )
}

const blockClassName =
  "flex min-h-24 items-end justify-between gap-items rounded-none px-section py-group text-2xl font-medium tracking-tight"

const copySetupPrompt = () =>
  navigator.clipboard.writeText(setupPrompt).then(
    () => toast.success("Setup prompt copied"),
    () => toast.error("Couldn't copy the prompt"),
  )

function HeroB() {
  const manager = usePackageManager()
  return (
    <section aria-labelledby="hero-b-title" className="flex flex-col gap-section py-section">
      <h1
        id="hero-b-title"
        className="max-w-6xl text-5xl leading-none font-normal tracking-tighter text-balance md:text-7xl xl:text-8xl"
      >
        React components that people and their agents operate together.
      </h1>
      <div className="grid grid-cols-5 border max-lg:grid-cols-1">
        <div className="col-span-2 flex flex-col gap-group border-e p-section max-lg:col-span-1 max-lg:border-e-0 max-lg:border-b">
          <p className="font-mono text-body-sm text-muted-foreground">/agent-ready</p>
          <p className="text-title">
            Give an agent a page built with Eskais UI. It reads every control by its name, and acts on it.
          </p>
          <p className="text-body text-muted-foreground">
            Each control is a UI SDK part, so the keyboard, focus and ARIA a person relies on are what an agent reads
            too. A press on anything marked <Code>data-agent-confirm</Code> waits for a person; an action that can't run
            says why.
          </p>
          <CodeBlock
            code={shadcnAdd(manager, "@eskais/agent-task-board")}
            language="bash"
            wrap
            aria-label="Install command"
            className="mt-auto text-start"
          />
        </div>
        <div className="col-span-3 flex flex-col max-lg:col-span-1">
          <div className="grid grid-cols-2 border-b max-sm:grid-cols-1">
            <ButtonLink className={cn(blockClassName, "h-auto")} {...followTo("/docs/installation")}>
              Get started
              <ArrowRightIcon className="size-6 rtl:-scale-x-100" />
            </ButtonLink>
            <Button
              variant="secondary"
              className={cn(blockClassName, "h-auto bg-link text-primary-foreground hover:bg-link")}
              onClick={copySetupPrompt}
            >
              Copy setup prompt
              <CopyIcon className="size-6" />
            </Button>
          </div>
          <Blueprint />
        </div>
      </div>
    </section>
  )
}

const SliderDemo = lazy(() => import("../examples/slider"))
const OtpInputDemo = lazy(() => import("../examples/otp-input"))
const SegmentedControlDemo = lazy(() => import("../examples/segmented-control"))
const RatingDemo = lazy(() => import("../examples/rating"))
const SwitchDemo = lazy(() => import("../examples/switch"))
const ToggleGroupDemo = lazy(() => import("../examples/toggle-group"))

const shelf: { name: string; demo: ComponentType }[] = [
  { name: "slider", demo: SliderDemo },
  { name: "otp-input", demo: OtpInputDemo },
  { name: "segmented-control", demo: SegmentedControlDemo },
  { name: "rating", demo: RatingDemo },
  { name: "switch", demo: SwitchDemo },
  { name: "toggle-group", demo: ToggleGroupDemo },
]

const titleOf = (name: string) =>
  name
    .split("-")
    .map((word) => (word === "otp" ? "OTP" : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ")

function ShelfB() {
  return (
    <section aria-labelledby="shelf-b-title" className="flex flex-col gap-section py-section">
      <h2 id="shelf-b-title" className="max-w-4xl text-4xl font-normal tracking-tighter text-balance md:text-6xl">
        Live, not screenshots. Try them.
      </h2>
      <ul className="grid grid-cols-3 border-s border-t max-lg:grid-cols-2 max-md:grid-cols-1">
        {shelf.map(({ name, demo: Demo }) => (
          <li
            key={name}
            className="relative flex min-h-56 flex-col justify-between gap-group overflow-hidden border-e border-b p-section"
          >
            <Link
              {...linkTo(`/docs/components/${name}`)}
              variant="plain"
              className="text-4xl leading-none font-normal tracking-tighter text-muted-foreground hover:text-foreground"
            >
              {titleOf(name)}
            </Link>
            <Deferred className="h-32 items-center justify-center">
              <Demo />
            </Deferred>
          </li>
        ))}
      </ul>
    </section>
  )
}

function CategoriesB() {
  return (
    <section aria-labelledby="categories-b-title" className="flex flex-col gap-group py-section">
      <h2 id="categories-b-title" className="text-4xl font-normal tracking-tighter md:text-6xl">
        Seventeen shelves.
      </h2>
      <ul className="grid grid-cols-6 border-s border-t max-lg:grid-cols-3 max-md:grid-cols-2">
        {categories.map((category) => (
          <li key={category.name} className="border-e border-b">
            <Link
              {...linkTo(`/docs/components#${slug(category.name)}`)}
              variant="plain"
              className="flex h-full items-center justify-between gap-items px-inset-item py-group text-body hover:bg-muted"
            >
              {category.name}
              <span className="font-mono text-caption text-muted-foreground tabular-nums">{category.items.length}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export { CategoriesB, HeroB, ShelfB }

import { lazy, useState } from "react"

import { Button } from "@/components/ui/button"
import { Link } from "@/components/ui/link"
import { cn } from "@/lib/utils"

import { linkTo } from "../router"
import { AssistantKind } from "./assistant-kind"
import { Deferred } from "./deferred"
import { LandingSection } from "./landing-section"
import { PreviewScope } from "./preview-scope"

const AssistantsStage = lazy(() => import("./assistants-stage"))

const assistants = [
  {
    kind: AssistantKind.recorder,
    title: "Do it once, repeat it",
    text: "Change one customer while it records. Then run the same steps on the rows you pick, with no AI.",
    start: "Record a task",
    docs: "Process recorder",
  },
  {
    kind: AssistantKind.guide,
    title: "Learn by doing",
    text: "A tour on the real controls. It moves on when you've done a step, or does the step for you.",
    start: "Start the tour",
    docs: "Page guide",
  },
  {
    kind: AssistantKind.copilot,
    title: "Say it in words",
    text: "The copilot marks every change on the table before it touches anything. You drop, correct or apply.",
    start: "Ask the copilot",
    docs: "Page copilot",
  },
] as const

function Assistants() {
  const [active, setActive] = useState<AssistantKind | null>(null)
  return (
    <LandingSection
      id="assistants"
      title="Help that works on the real screen."
      description="Because every control has a name, a page can record a task, teach it, or take it as a request. Try all three on this table. They ask before anything destructive, and undo what can be undone."
    >
      <div className="flex flex-col border">
        <ul className="grid grid-cols-3 max-lg:grid-cols-1">
          {assistants.map(({ kind, title, text, start, docs }) => {
            const isActive = active === kind
            return (
              <li
                key={kind}
                data-active={isActive ? "" : undefined}
                className={cn(
                  "flex flex-col gap-group border-b px-section py-group not-last:border-e max-lg:not-last:border-e-0",
                  "transition-colors duration-micro ease-standard data-active:bg-muted",
                )}
              >
                <div className="flex flex-col gap-inline">
                  <h3 className="text-title">{title}</h3>
                  <p className="text-body-sm text-pretty text-muted-foreground">{text}</p>
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-group">
                  <Button
                    size="sm"
                    variant={isActive ? "outline" : "default"}
                    onClick={() => setActive(isActive ? null : kind)}
                  >
                    {isActive ? "Close it" : start}
                  </Button>
                  <Link {...linkTo(`/docs/components/${kind}`)} variant="nav" className="text-body-sm">
                    {docs} docs
                  </Link>
                </div>
              </li>
            )
          })}
        </ul>
        <PreviewScope className="p-section narrow:p-group">
          <Deferred className="min-h-112">
            <AssistantsStage active={active} onClose={() => setActive(null)} />
          </Deferred>
        </PreviewScope>
      </div>
    </LandingSection>
  )
}

export { Assistants }

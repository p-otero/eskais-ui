import { CopyIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { ButtonLink } from "@/components/ui/button-link"
import { CodeBlock } from "@/components/ui/code-block"
import { Link } from "@/components/ui/link"
import { ProposalActions } from "@/components/ui/proposal-actions"
import { StatusPill } from "@/components/ui/status-pill"
import { ThemedImage } from "@/components/ui/themed-image"

import tsxDark from "../guides/mockups/tsx-dark.webp"
import tsxLight from "../guides/mockups/tsx-light.webp"
import { usePackageManager } from "../hooks/use-package-manager"
import { shadcnAdd } from "../package-manager"
import { followTo, linkTo } from "../router"
import { AppearanceBar } from "./appearance-bar"
import { copySetupPrompt } from "./quick-start"

const Decision = { approved: "approved", rejected: "rejected" } as const
type Decision = (typeof Decision)[keyof typeof Decision]

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function ProposalPreview() {
  const [decision, setDecision] = useState<Decision>()
  return (
    <div className="flex h-control items-center gap-items" aria-live="polite">
      {decision === undefined ? (
        <ProposalActions
          taskId="T-011"
          mode="live"
          onApprove={async () => {
            await wait(500)
            setDecision(Decision.approved)
          }}
          onReject={async () => {
            await wait(300)
            setDecision(Decision.rejected)
          }}
        />
      ) : (
        <>
          <StatusPill tone={decision === Decision.approved ? "success" : "neutral"} dot>
            Proposal {decision}
          </StatusPill>
          <Button size="sm" variant="ghost" onClick={() => setDecision(undefined)}>
            Undo
          </Button>
        </>
      )}
    </div>
  )
}

function MockupPreview() {
  return (
    <ThemedImage
      src={tsxLight}
      srcDark={tsxDark}
      alt="A mockup of an API keys screen, built from the project's own components."
      width={1200}
      height={458}
      decoding="async"
      className="h-auto w-44 rounded-control border bg-card"
    />
  )
}

const contents: { path: string; title: string; text: string; preview?: ReactNode }[] = [
  {
    path: "/docs/components",
    title: "Components",
    text: "Each control is a UI SDK part an agent can name. Try this proposal's buttons.",
    preview: <ProposalPreview />,
  },
  {
    path: "/docs/app-sdk",
    title: "App SDK",
    text: "Turn a resource into a table, a form and a detail page that read and write your data.",
  },
  {
    path: "/docs/mockups",
    title: "Mockups",
    text: "Sketch a screen with your own components and review it before it's built.",
    preview: <MockupPreview />,
  },
]

function HeroB() {
  const manager = usePackageManager()
  return (
    <section aria-labelledby="hero-b-title" className="flex flex-col gap-group pt-section">
      <h1
        id="hero-b-title"
        className="max-w-6xl text-5xl leading-none font-normal tracking-tighter text-balance md:text-7xl xl:text-8xl"
      >
        React components that people and their agents operate together.
      </h1>
      <div className="grid grid-cols-12 gap-section border-t pt-group max-lg:grid-cols-1">
        <div className="col-span-5 flex flex-col gap-group max-lg:col-span-1">
          <p className="text-body text-pretty text-muted-foreground md:text-lg/7">
            Copied into your repo with shadcn. Restyled by token. One screen for your team and your agent.
          </p>
          <div className="flex flex-wrap gap-items">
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
        <ol className="col-span-7 flex flex-col max-lg:col-span-1">
          {contents.map((entry, index) => (
            <li
              key={entry.path}
              className="grid min-h-20 grid-cols-12 items-center gap-x-group gap-y-items border-b py-items first:pt-0 max-sm:grid-cols-6"
            >
              <span className="col-span-1 font-mono text-caption text-muted-foreground tabular-nums">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div className="col-span-6 flex flex-col gap-inline max-sm:col-span-5">
                <Link {...linkTo(entry.path)} variant="plain" className="w-fit text-2xl tracking-tight hover:underline">
                  {entry.title}
                </Link>
                <p className="text-body-sm text-muted-foreground">{entry.text}</p>
              </div>
              <div className="col-span-5 flex justify-end max-sm:col-span-5 max-sm:col-start-2 max-sm:justify-start">
                {entry.preview}
              </div>
            </li>
          ))}
        </ol>
      </div>
      <AppearanceBar className="border-y py-items" />
    </section>
  )
}

export { HeroB }

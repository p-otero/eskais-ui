import { ArrowRightIcon, CopyIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ButtonLink } from "@/components/ui/button-link"
import { CodeBlock } from "@/components/ui/code-block"
import { Link } from "@/components/ui/link"

import { usePackageManager } from "../hooks/use-package-manager"
import { shadcnAdd } from "../package-manager"
import { followTo, linkTo } from "../router"
import { copySetupPrompt } from "./quick-start"

const contents = [
  {
    path: "/docs/components",
    title: "Components",
    text: "Forms, overlays, data, editors and agent tasks, each a UI SDK part an agent can name.",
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
  },
]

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
      <div className="grid grid-cols-12 gap-section border-t pt-section max-lg:grid-cols-1">
        <div className="col-span-5 flex flex-col gap-group max-lg:col-span-1">
          <p className="max-w-xl text-body text-pretty text-muted-foreground md:text-lg/7">
            Accessible components on Vercel UI SDK, copied into your repo with shadcn. Restyle them by density, radius,
            palette or glass, and let an agent work the same screens your people do.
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
        <ol className="col-span-6 col-start-7 flex flex-col max-lg:col-span-1 max-lg:col-start-1">
          {contents.map((entry, index) => (
            <li key={entry.path} className="border-b first:border-t">
              <Link
                {...linkTo(entry.path)}
                variant="plain"
                className="group grid grid-cols-12 items-baseline gap-group py-group hover:text-foreground"
              >
                <span className="col-span-1 font-mono text-caption text-muted-foreground tabular-nums">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="col-span-4 text-2xl tracking-tight max-sm:col-span-11">{entry.title}</span>
                <span className="col-span-6 text-body-sm text-muted-foreground max-sm:col-span-11 max-sm:col-start-2">
                  {entry.text}
                </span>
                <ArrowRightIcon className="col-span-1 size-4 justify-self-end text-muted-foreground transition-transform rtl:-scale-x-100 duration-micro ease-standard group-hover:translate-x-0.5 max-sm:hidden" />
              </Link>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

export { HeroB }

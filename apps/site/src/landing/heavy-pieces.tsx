import { lazy, Suspense, useState, type ComponentType } from "react"

import { Button, ButtonLabel } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Link } from "@/components/ui/link"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

import { linkTo } from "../router"
import { repositoryUrl } from "../site"
import {
  AgentSafetyLive,
  DjBoothPoster,
  DocumentViewerPoster,
  DocumentWorkspacePoster,
  GitPoster,
  MarkdownEditorPoster,
  TerminalPoster,
} from "./heavy-posters"
import { LandingSection } from "./landing-section"

type Piece = {
  id: string
  title: string
  value: string
  links: readonly { name: string; label: string }[]
  /** Where a figure in `value` comes from: the benchmark that measures it. */
  sources?: readonly { href: string; label: string }[]
  poster: ComponentType
  /** The component's own example, which loads only once someone presses Run it here. */
  demo: ComponentType
  /** Takes the whole row; its demo fills the stage, over the poster until it loads. */
  wide?: boolean
}

const KillSwitchDemo = lazy(() => import("../examples/kill-switch"))
const ToolApprovalDemo = lazy(() => import("../examples/tool-approval"))

function AgentSafetyDemo() {
  return (
    <div className="flex w-full flex-col items-center gap-group">
      <KillSwitchDemo />
      <ToolApprovalDemo />
    </div>
  )
}

const pieces: readonly Piece[] = [
  {
    id: "document-viewer",
    title: "Document viewer",
    value: "PDF, Word, Excel and CSV in one viewer; each format's renderer loads when a file needs it.",
    links: [{ name: "document-viewer", label: "Document viewer" }],
    poster: DocumentViewerPoster,
    demo: lazy(() => import("../examples/document-viewer")),
  },
  {
    id: "markdown-editor",
    title: "Markdown editor",
    value: "A live preview that keeps every byte of the Markdown, with slash menus, wikilinks and agent actions.",
    links: [{ name: "markdown-editor", label: "Markdown editor" }],
    poster: MarkdownEditorPoster,
    demo: lazy(() => import("../examples/markdown-editor")),
  },
  {
    id: "document-workspace",
    title: "Document workspace",
    value: "Explorer, tabs, outline, backlinks and quick open: a notes app in one component.",
    links: [{ name: "document-workspace", label: "Document workspace" }],
    poster: DocumentWorkspacePoster,
    demo: lazy(() => import("../examples/document-workspace")),
  },
  {
    id: "git",
    title: "Diffs and history",
    value: "Review patches of 500 files split or unified, and walk a commit graph of 50,000 commits.",
    links: [
      { name: "git-diff", label: "Git diff" },
      { name: "commit-history", label: "Commit history" },
    ],
    sources: [
      { href: `${repositoryUrl}/blob/main/tooling/diff-bench.mjs`, label: "500-file benchmark" },
      { href: `${repositoryUrl}/blob/main/tooling/git-bench.mjs`, label: "50,000-commit benchmark" },
    ],
    poster: GitPoster,
    demo: lazy(() => import("../examples/git-diff")),
  },
  {
    id: "terminal",
    title: "Terminal",
    value: "xterm.js in the theme's colours and fonts, wired to a WebSocket or Electron's IPC.",
    links: [{ name: "terminal", label: "Terminal" }],
    poster: TerminalPoster,
    demo: lazy(() => import("../examples/terminal")),
  },
  {
    id: "agent-safety",
    title: "Agent safety",
    value: "Approve one tool call byte for byte, stop every agent at once, and see what hides in their text.",
    links: [
      { name: "tool-approval", label: "Tool approval" },
      { name: "kill-switch", label: "Kill switch" },
      { name: "visible-text", label: "Visible text" },
    ],
    poster: AgentSafetyLive,
    demo: AgentSafetyDemo,
  },
  {
    id: "dj-booth",
    title: "DJ booth",
    value:
      "Two turntables and a mixer in 3D that an agent plays in bars, through the same knobs and records you can grab.",
    links: [{ name: "dj-booth", label: "DJ booth" }],
    poster: DjBoothPoster,
    demo: lazy(() => import("./dj-booth-demo")),
    wide: true,
  },
]

const runLabel = "Run it here"
const posterLabel = "Show the poster"

function Stage({ piece, live }: { piece: Piece; live: boolean }) {
  const Poster = piece.poster
  const Demo = piece.demo
  if (piece.wide) {
    return (
      <div data-slot="heavy-stage" className="relative mt-auto h-176 overflow-hidden rounded-surface border bg-muted">
        <Suspense fallback={<Poster />}>{live ? <Demo /> : <Poster />}</Suspense>
      </div>
    )
  }
  return (
    <div data-slot="heavy-stage" className="relative mt-auto h-88 rounded-surface narrow:h-72 border bg-muted">
      {live ? (
        <Suspense fallback={<Skeleton className="size-full" />}>
          <ScrollArea data-scroll-fade="" className="absolute! inset-0">
            <ScrollAreaViewport className="flex px-group py-group">
              <div className="m-auto flex w-full min-w-0 justify-center">
                <Demo />
              </div>
            </ScrollAreaViewport>
            <ScrollAreaScrollbar data-agent-hidden="" />
            <ScrollAreaScrollbar orientation="horizontal" data-agent-hidden="" />
          </ScrollArea>
        </Suspense>
      ) : (
        <Poster />
      )}
    </div>
  )
}

function PieceTile({ piece }: { piece: Piece }) {
  const [live, setLive] = useState(false)
  const titleId = `heavy-${piece.id}-title`
  return (
    <Card
      data-slot="heavy-tile"
      aria-labelledby={titleId}
      className={cn(piece.wide && "col-span-full")}
      render={(props) => <article {...props} />}
    >
      <CardHeader>
        <CardTitle headingLevel={3} id={titleId}>
          {piece.title}
        </CardTitle>
        <CardDescription className="text-body-sm text-pretty">{piece.value}</CardDescription>
        <ul className="flex flex-wrap gap-x-group gap-y-inline text-body-sm" aria-label={`${piece.title} docs`}>
          {piece.links.map((link) => (
            <li key={link.name}>
              <Link {...linkTo(`/docs/components/${link.name}`)} variant="nav">
                {link.label} docs
              </Link>
            </li>
          ))}
          {piece.sources?.map((source) => (
            <li key={source.href}>
              <Link href={source.href} external variant="nav">
                {source.label}
              </Link>
            </li>
          ))}
        </ul>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        <Stage piece={piece} live={live} />
      </CardContent>
      <CardFooter>
        <Button size="sm" variant="outline" aria-describedby={titleId} onClick={() => setLive((now) => !now)}>
          <ButtonLabel alternatives={[live ? runLabel : posterLabel]}>{live ? posterLabel : runLabel}</ButtonLabel>
          <span className="sr-only">: {piece.title}</span>
        </Button>
      </CardFooter>
    </Card>
  )
}

function HeavyPieces() {
  return (
    <LandingSection
      id="heavy-pieces"
      title="The heavy pieces, without another library."
      description="Documents, an editor, diffs, a terminal and the controls that keep agents in check: on the same tokens as the rest, and each loads only when you run it."
    >
      <div className="grid grid-cols-3 gap-items max-lg:grid-cols-2 max-md:grid-cols-1">
        {pieces.map((piece) => (
          <PieceTile key={piece.id} piece={piece} />
        ))}
      </div>
    </LandingSection>
  )
}

export { HeavyPieces }

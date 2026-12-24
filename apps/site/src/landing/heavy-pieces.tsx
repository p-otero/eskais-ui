import { lazy, Suspense, useState, type ComponentType } from "react"

import { Button, ButtonLabel } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Link } from "@/components/ui/link"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

import { linkTo } from "../router"
import { repositoryUrl } from "../site"
import { Deferred } from "./deferred"
import { DjBoothPoster, DocumentViewerPoster, GitPoster, MarkdownEditorPoster } from "./heavy-posters"
import { LandingSection } from "./landing-section"
import { PreviewScope } from "./preview-scope"

type PieceWords = {
  id: string
  title: string
  value: string
  links: readonly { name: string; label: string }[]
  /** Where a figure in `value` comes from: the benchmark that measures it. */
  sources?: readonly { href: string; label: string }[]
}

type LivePiece = PieceWords & {
  /** Its width in the section's columns and the height its demo takes, which its box holds before it loads. */
  className: string
  stage: string
  /** The component's own example, which loads as it nears the viewport. */
  demo: ComponentType
}

type Piece = PieceWords & {
  poster: ComponentType
  /** The component's own example, which loads only once someone presses Run it here. */
  demo: ComponentType
  /** Takes the whole row; its demo fills the stage, over the poster until it loads. */
  wide?: boolean
}

const livePieces: readonly LivePiece[] = [
  {
    id: "event-calendar",
    title: "Event calendar",
    value:
      "Drag an event, stretch it, or draw a new one on empty time. Move a repeating one and it asks: this, the following or all.",
    links: [
      { name: "event-calendar", label: "Event calendar" },
      { name: "recurrence-field", label: "Repeat rules" },
    ],
    className: "col-span-full",
    stage: "h-160",
    demo: lazy(() => import("../examples/event-calendar")),
  },
  {
    id: "node-canvas",
    title: "Node canvas",
    value: "Drag from a port to connect two steps. The ports that can take the line light up.",
    links: [
      { name: "node-canvas", label: "Node canvas" },
      { name: "zoom-pan", label: "Zoom and pan" },
    ],
    className: "col-span-2 max-lg:col-span-full",
    stage: "h-112",
    demo: lazy(() => import("../examples/node-canvas")),
  },
  {
    id: "json-viewer",
    title: "JSON editor",
    value: "Double-click a value to change it. Each type gets its own field, and Ctrl+Z takes it back.",
    links: [{ name: "json-viewer", label: "JSON editor" }],
    className: "max-lg:col-span-full",
    stage: "h-112",
    demo: lazy(() => import("../examples/json-viewer")),
  },
]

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
    <div data-slot="heavy-stage" className="relative mt-auto h-72 rounded-surface border bg-muted">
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

function PieceLinks({ piece }: { piece: PieceWords }) {
  return (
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
  )
}

function LivePieceTile({ piece }: { piece: LivePiece }) {
  const titleId = `live-${piece.id}-title`
  const Demo = piece.demo
  return (
    <article aria-labelledby={titleId} className={cn("flex min-w-0 flex-col gap-group", piece.className)}>
      <header className="flex flex-1 flex-col gap-inline">
        <div className="flex flex-wrap items-baseline justify-between gap-x-section gap-y-inline">
          <h3 id={titleId} className="text-title">
            {piece.title}
          </h3>
          <PieceLinks piece={piece} />
        </div>
        <p className="text-body-sm text-pretty text-muted-foreground">{piece.value}</p>
      </header>
      <Deferred className={piece.stage}>
        <ScrollArea className="size-full">
          <ScrollAreaViewport>
            <Demo />
          </ScrollAreaViewport>
          <ScrollAreaScrollbar data-agent-hidden="" />
        </ScrollArea>
      </Deferred>
    </article>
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
        <PieceLinks piece={piece} />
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

// Spec: a last tile alone in its row takes the whole row, so the list can grow by one.
const gridClassName = "grid grid-cols-3 gap-section max-lg:grid-cols-2 max-md:grid-cols-1"
const tilesClassName =
  "grid grid-cols-3 gap-items max-lg:grid-cols-2 max-md:grid-cols-1 lg:[&>:last-child:nth-child(3n+1)]:col-span-full max-lg:[&>:last-child:nth-child(odd)]:col-span-full"

function HeavyPieces() {
  return (
    <LandingSection
      id="components"
      number={1}
      chapter="Components"
      title="Whole tools, and the parts they're made of."
      description="A calendar, a canvas and an editor on the same tokens as the smallest button, and an agent can use every one. Try them here; the larger ones load when you run them."
    >
      <PreviewScope className={gridClassName}>
        {livePieces.map((piece) => (
          <LivePieceTile key={piece.id} piece={piece} />
        ))}
      </PreviewScope>
      <div className={tilesClassName}>
        {pieces.map((piece) => (
          <PieceTile key={piece.id} piece={piece} />
        ))}
      </div>
    </LandingSection>
  )
}

export { HeavyPieces }

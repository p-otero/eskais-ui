import type { ReactNode } from "react"

import { VisibleText } from "@/components/ui/visible-text"
import { cn } from "@/lib/utils"

import djBoothPoster from "../assets/dj-booth-poster.webp"
import { useHydrated } from "../hooks/use-hydrated"

// Perf: a poster's caption is in the prerendered page and its drawing, decorative markup that would add some 30 kB to
// the landing's HTML, draws after hydration in its fixed box; the component it stands for loads only on a press.
function Poster({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const hydrated = useHydrated()
  return (
    <figure className="size-full">
      <figcaption className="sr-only">{label}</figcaption>
      {hydrated && (
        <div
          aria-hidden="true"
          className={cn("flex size-full flex-col gap-items overflow-hidden p-group text-body-sm", className)}
        >
          {children}
        </div>
      )}
    </figure>
  )
}

const line = "h-2 rounded-full bg-skeleton"
const mono = "font-mono text-caption"

function DocumentViewerPoster() {
  return (
    <Poster label="A PDF report open in the document viewer, with its toolbar and the formats it reads">
      <div className="flex items-center justify-between gap-items rounded-control border bg-card px-inset-chip py-inset-chip text-caption">
        <span className="font-medium">report.pdf</span>
        <span className="text-muted-foreground tabular-nums">Page 1 of 3 · 100%</span>
      </div>
      <div className="flex flex-1 flex-col gap-items rounded-surface border bg-background p-group shadow-surface">
        <span className="text-title-sm">Quarterly report</span>
        <span className={cn(line, "w-full")} />
        <span className={cn(line, "w-11/12")} />
        <span className={cn(line, "w-4/5")} />
        <div className="mt-auto grid grid-cols-3 gap-inline">
          <span className="h-10 rounded-sm bg-info-soft" />
          <span className="h-14 rounded-sm bg-violet-soft" />
          <span className="h-8 rounded-sm bg-success-soft" />
        </div>
      </div>
      <div className={cn("flex gap-inline", mono)}>
        {["PDF", "DOCX", "XLSX", "CSV"].map((format) => (
          <span key={format} className="rounded-control border bg-card px-inset-chip py-inset-chip">
            {format}
          </span>
        ))}
      </div>
    </Poster>
  )
}

function MarkdownEditorPoster() {
  return (
    <Poster label="Markdown on the left and the editor's live preview of it on the right" className="grid grid-cols-2">
      <div className={cn("flex flex-col gap-inline rounded-surface border bg-card p-items", mono)}>
        <span># Release notes</span>
        <span>Draft for the **beta** cut.</span>
        <span>- [x] Freeze the schema</span>
        <span>- [ ] Rotate the keys</span>
      </div>
      <div className="flex flex-col gap-inline rounded-surface border bg-background p-items">
        <span className="text-title-sm">Release notes</span>
        <span>
          Draft for the <strong>beta</strong> cut.
        </span>
        <span className="flex items-center gap-inline">
          <span className="size-3 shrink-0 rounded-sm border-4 border-success" /> Freeze the schema
        </span>
        <span className="flex items-center gap-inline">
          <span className="size-3 shrink-0 rounded-sm border border-input-strong" /> Rotate the keys
        </span>
      </div>
    </Poster>
  )
}

function DocumentWorkspacePoster() {
  return (
    <Poster label="A notes workspace: an explorer of files, a tab and the open document" className="grid grid-cols-3">
      <div className="flex flex-col gap-inline rounded-surface border bg-card p-items text-caption">
        <span className="font-medium">Notes</span>
        {["Roadmap.md", "Ideas.md", "Standup.md"].map((file) => (
          <span key={file} className="truncate border-s ps-inline text-muted-foreground">
            {file}
          </span>
        ))}
      </div>
      <div className="col-span-2 flex flex-col gap-items rounded-surface border bg-background p-items">
        <span className="self-start rounded-sm border-b-2 border-primary text-caption font-medium">Roadmap.md</span>
        <span className="text-title-sm">Roadmap</span>
        <span className={cn(line, "w-full")} />
        <span className={cn(line, "w-3/4")} />
        <span className="mt-auto text-caption text-muted-foreground">Saved · 3 backlinks</span>
      </div>
    </Poster>
  )
}

const diffLines = [
  { sign: " ", text: "const total = items.reduce(sum, 0)", className: "" },
  { sign: "−", text: "return Math.round(total)", className: "bg-destructive-soft text-destructive-soft-foreground" },
  { sign: "+", text: "return roundCents(total)", className: "bg-success-soft text-success-soft-foreground" },
]

const commits = [
  { hash: "a1f3c9e", title: "Round totals to cents" },
  { hash: "7d20b41", title: "Merge branch checkout" },
  { hash: "c94e0f2", title: "Add the cart summary" },
]

function GitPoster() {
  return (
    <Poster label="A diff of one file with a removed and an added line, above three commits on a graph">
      <div className="flex flex-col rounded-surface border bg-card">
        <div className={cn("flex justify-between border-b px-inset-chip py-inset-chip", mono)}>
          <span>src/cart.ts</span>
          <span>
            <span className="text-success">+1</span> <span className="text-destructive">−1</span>
          </span>
        </div>
        {diffLines.map((entry) => (
          <span key={entry.text} className={cn("flex gap-inline px-inset-chip", mono, entry.className)}>
            <span aria-hidden="true">{entry.sign}</span>
            <span className="truncate">{entry.text}</span>
          </span>
        ))}
      </div>
      <ol className="flex flex-col gap-inline text-caption">
        {commits.map((commit, index) => (
          <li key={commit.hash} className="flex items-center gap-inline">
            <span
              className={cn(
                "size-2.5 shrink-0 rounded-full border-2 border-primary",
                index === 1 ? "bg-background" : "bg-primary",
              )}
            />
            <span className="font-mono text-muted-foreground">{commit.hash}</span>
            <span className="truncate">{commit.title}</span>
          </li>
        ))}
      </ol>
    </Poster>
  )
}

function TerminalPoster() {
  return (
    <Poster label="A terminal that ran a build and a test run" className="p-0">
      <div className={cn("flex size-full flex-col gap-inline rounded-surface border bg-card p-group", mono)}>
        <span>
          <span className="text-success">~/shop</span> $ bun run build
        </span>
        <span className="text-muted-foreground">building for production…</span>
        <span>
          <span className="text-success">✓</span> 182 modules transformed in 1.4s
        </span>
        <span>
          <span className="text-success">~/shop</span> $ bun test
        </span>
        <span>
          <span className="text-success">48 pass</span> <span className="text-destructive">1 fail</span>
        </span>
        <span>
          <span className="text-success">~/shop</span> ${" "}
          <span className="inline-block h-3.5 w-2 translate-y-0.5 bg-foreground" />
        </span>
      </div>
    </Poster>
  )
}

function DjBoothPoster() {
  return (
    <Poster label="Two turntables and a mixer on a wooden table, in a room of white tiles" className="p-0">
      <img
        src={djBoothPoster}
        alt=""
        width={1280}
        height={704}
        loading="lazy"
        decoding="async"
        className="size-full object-cover"
      />
    </Poster>
  )
}

const hidden = ["invoice_‮fdp.exe", "pay​pal.com", "total: 100"]

/** Not a poster: VisibleText is small enough to run in the prerendered page. */
function AgentSafetyLive() {
  return (
    <div className="flex size-full flex-col justify-center gap-items p-group">
      <span className="text-caption text-muted-foreground">Text an agent wrote, every hidden character shown:</span>
      <ul className="flex flex-col gap-inline text-body-sm">
        {hidden.map((text) => (
          <li key={text} className="rounded-control border bg-card px-inset-item py-inset-item">
            <VisibleText text={text} />
          </li>
        ))}
      </ul>
    </div>
  )
}

export {
  AgentSafetyLive,
  DjBoothPoster,
  DocumentViewerPoster,
  DocumentWorkspacePoster,
  GitPoster,
  MarkdownEditorPoster,
  TerminalPoster,
}

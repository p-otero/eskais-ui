"use client"

import { createContext, use, useMemo, type ComponentProps, type ReactNode } from "react"
import { ImageIcon, TriangleAlertIcon } from "lucide-react"

import type { CodeBlockLabels } from "@/components/ui/code-block"
import { settledMarkdown } from "@/components/ui/conversation-markdown-tail"
import { Link } from "@/components/ui/link"
import { MarkdownView, type MarkdownImage, type MarkdownLink } from "@/components/ui/markdown-view"
import { VisibleText } from "@/components/ui/visible-text"
import { cn } from "@/lib/utils"

type ConversationMarkdownLabels = {
  /** Read before a link's destination when its text names another site: "goes to". */
  mismatch: string
  /** Read after a link that opens in a new tab. */
  newTab: string
  /** Read before an image's alt text, which shows in its place. */
  image: string
}

const conversationMarkdownLabels: ConversationMarkdownLabels = {
  mismatch: "goes to",
  newTab: "(opens in a new tab)",
  image: "Image",
}

type ConversationMarkdownProps = Omit<ComponentProps<"div">, "children"> & {
  /** Markdown an agent wrote: untrusted. */
  markdown: string
  /** The reply is still arriving: Markdown that the next token could change waits, so nothing shown is taken back. */
  streaming?: boolean
  labels?: Partial<ConversationMarkdownLabels>
  codeLabels?: Partial<CodeBlockLabels>
}

const LabelsContext = createContext(conversationMarkdownLabels)

const followable = new Set(["http:", "https:", "mailto:"])
const HOST_IN_TEXT = /(?:^|[\s(<"'])((?:[\p{L}\p{N}-]+\.)+[\p{L}]{2,})(?=$|[\s/:)>"',.?!])/u

function parseUrl(raw: string) {
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw.trim())) return null
  try {
    return new URL(raw.trim())
  } catch {
    return null
  }
}

function asciiHost(host: string) {
  try {
    return new URL(`https://${host}`).hostname
  } catch {
    return host.toLowerCase()
  }
}

const bareHost = (host: string) => host.replace(/^www\./, "").replace(/\.$/, "")

function destinationOf(url: URL) {
  if (url.protocol === "mailto:") return `${url.pathname}${url.search}`
  return url.host
}

function mismatched(text: string, url: URL) {
  if (url.protocol === "mailto:") {
    const address = /[^\s@<>"']+@[^\s@<>"']+/.exec(text)?.[0]
    return address !== undefined && address.toLowerCase() !== url.pathname.toLowerCase()
  }
  const named = HOST_IN_TEXT.exec(text)?.[1]
  return named !== undefined && bareHost(asciiHost(named)) !== bareHost(url.hostname)
}

function AgentLink({ href, title, children, text }: MarkdownLink) {
  const labels = use(LabelsContext)
  const url = parseUrl(href)
  if (!url || !followable.has(url.protocol)) {
    return (
      <span data-slot="conversation-markdown-inert-link">
        {children}{" "}
        <span className="text-muted-foreground">
          (<VisibleText text={href} />)
        </span>
      </span>
    )
  }
  const destination = destinationOf(url)
  const wrong = mismatched(text, url)
  const spelledOut = text.trim() === href.trim() || text.trim() === destination
  return (
    <Link
      href={url.href}
      title={title ?? url.href}
      external
      newTab
      labels={{ newTab: labels.newTab }}
      fast={false}
      rel="nofollow"
      referrerPolicy="no-referrer"
      data-mismatch={wrong ? "" : undefined}
      className="data-mismatch:decoration-warning"
    >
      {children}
      {spelledOut && !wrong ? null : (
        <span
          data-slot="conversation-markdown-destination"
          className={cn(
            "ms-inline inline-flex items-baseline gap-inline text-caption no-underline",
            wrong ? "text-warning-soft-foreground" : "text-muted-foreground",
          )}
        >
          {wrong ? (
            <>
              <TriangleAlertIcon aria-hidden="true" className="size-3 shrink-0 self-center" />
              <span className="sr-only">{labels.mismatch} </span>
            </>
          ) : null}
          <VisibleText text={destination} />
        </span>
      )}
    </Link>
  )
}

function AgentImage({ src, alt }: MarkdownImage) {
  const labels = use(LabelsContext)
  const url = parseUrl(src)
  const shown =
    url && (url.protocol === "http:" || url.protocol === "https:") ? url.href : `${url?.protocol ?? src.slice(0, 40)}…`
  return (
    <span
      data-slot="conversation-markdown-image"
      className="inline-flex max-w-full flex-wrap items-baseline gap-inline rounded-control border border-dashed px-inset-chip text-body-sm"
    >
      <ImageIcon aria-hidden="true" className="size-3.5 shrink-0 self-center text-muted-foreground" />
      <span className="sr-only">{labels.image}: </span>
      <span>{alt}</span>
      <span className="text-caption text-muted-foreground wrap-anywhere">
        <VisibleText text={url ? shown : src} />
      </span>
    </span>
  )
}

const renderLink = (link: MarkdownLink): ReactNode => <AgentLink {...link} />
const renderImage = (image: MarkdownImage): ReactNode => <AgentImage {...image} />

/**
 * An agent's reply as Markdown, treated as untrusted: nothing loads from elsewhere (an image is its alt text and its
 * address), links show where they really go and open apart with no referrer, only http(s) and mailto follow, raw
 * HTML and wikilinks are text. While `streaming`, Markdown the next token could change waits, and blocks already shown
 * keep their elements.
 */
function ConversationMarkdown({
  markdown,
  streaming = false,
  labels: labelsProp,
  codeLabels,
  className,
  ...props
}: ConversationMarkdownProps) {
  const { mismatch, newTab, image } = { ...conversationMarkdownLabels, ...labelsProp }
  const labels = useMemo(() => ({ mismatch, newTab, image }), [mismatch, newTab, image])
  const shown = streaming ? settledMarkdown(markdown) : markdown
  return (
    <LabelsContext value={labels}>
      <MarkdownView
        data-no-fast-link=""
        data-slot="conversation-markdown"
        markdown={/^﻿?---/.test(shown) ? `\n${shown}` : shown}
        renderLink={renderLink}
        renderImage={renderImage}
        wikilinks="text"
        appendOnly
        codeLabels={codeLabels}
        className={cn("min-w-0 wrap-anywhere [&_td]:wrap-anywhere [&_th]:wrap-anywhere", className)}
        {...props}
      />
    </LabelsContext>
  )
}

export { ConversationMarkdown, conversationMarkdownLabels, settledMarkdown }
export type { ConversationMarkdownLabels, ConversationMarkdownProps }

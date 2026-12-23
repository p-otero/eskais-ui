"use client"

import { ChevronDownIcon, ChevronUpIcon, XIcon } from "lucide-react"
import { useRef, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import {
  assistantLabels,
  PageAssistantLabelsContext,
  usePageAssistantLabels,
  type PageAssistantLabelOverrides,
} from "@/components/ui/page-assistant-labels"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { useAssistantLayer, useHydrated, useKeptFocus } from "@/components/ui/use-page-assistant"
import { cn } from "@/lib/utils"

type PageAssistantProps = { labels?: PageAssistantLabelOverrides | undefined; children: ReactNode }

function AssistantLayer({ labels, children }: PageAssistantProps) {
  const ref = useRef<HTMLDivElement>(null)
  useAssistantLayer(ref)
  useKeptFocus(ref)
  return (
    <PageAssistantLabelsContext value={assistantLabels(labels)}>
      <div
        ref={ref}
        popover="manual"
        data-page-assistant=""
        data-slot="page-assistant"
        className="fixed inset-auto m-0 size-0 overflow-visible border-0 bg-transparent p-0 text-foreground"
      >
        {children}
      </div>
    </PageAssistantLabelsContext>
  )
}

/**
 * Where something that works on the page draws: above it and its dialogs, and never part of what it works on. Nothing
 * is drawn on the server.
 */
function PageAssistant(props: PageAssistantProps) {
  return useHydrated() ? <AssistantLayer {...props} /> : null
}

type PageAssistantPanelProps = {
  /** The panel's accessible name. */
  label: string
  /** The mark beside the title that says what the assistant is doing. */
  mark?: ReactNode
  title: ReactNode
  description?: ReactNode
  footer?: ReactNode
  /** The one action that stays in reach while a phone shows the panel as a strip. */
  stripAction?: ReactNode
  /** On a phone, whether the panel starts as a strip that leaves the page in view. */
  folded?: boolean
  /** What the panel is at. When it moves on, the person's own folding no longer counts. */
  phase?: string
  onClose?: (() => void) | undefined
  children?: ReactNode
}

/** A column beside the page, or a strip at the top of a phone that unfolds. */
function PageAssistantPanel({
  label,
  mark,
  title,
  description,
  footer,
  stripAction,
  folded = false,
  phase = String(folded),
  onClose,
  children,
}: PageAssistantPanelProps) {
  const labels = usePageAssistantLabels()
  const [chosen, setChosen] = useState({ phase, folded })
  const isFolded = chosen.phase === phase ? chosen.folded : folded
  const whenFolded = isFolded && "narrow:hidden"
  return (
    <section
      aria-label={label}
      data-slot="page-assistant-panel"
      data-assistant-panel=""
      // oxlint-disable-next-line eskais/floating-elevation -- it floats in the assistant layer, above the page and its dialogs
      className="pointer-events-auto flex flex-col surface-floating"
    >
      <header className="flex items-center gap-items px-group py-items">
        {mark}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-title-sm">{title}</h2>
          {description === undefined ? null : <div className="text-caption text-muted-foreground">{description}</div>}
        </div>
        {isFolded && stripAction !== undefined ? <div className="hidden narrow:flex">{stripAction}</div> : null}
        {children === undefined ? null : (
          <Button
            variant="ghost"
            size="icon"
            aria-label={isFolded ? labels.unfold : labels.fold}
            aria-expanded={!isFolded}
            className="hidden narrow:inline-flex"
            onClick={() => {
              setChosen({ phase, folded: !isFolded })
            }}
          >
            {isFolded ? <ChevronDownIcon /> : <ChevronUpIcon />}
          </Button>
        )}
        {onClose ? (
          <Button variant="ghost" size="icon" aria-label={labels.close} className="-me-items" onClick={onClose}>
            <XIcon />
          </Button>
        ) : null}
      </header>
      {children === undefined ? null : (
        <div className={cn("flex min-h-0 flex-col border-t", whenFolded)}>
          <ScrollArea className="flex min-h-0 flex-col">
            <ScrollAreaViewport aria-label={label} className="min-h-0">
              <div className="p-group">{children}</div>
            </ScrollAreaViewport>
            <ScrollAreaScrollbar />
          </ScrollArea>
        </div>
      )}
      {footer === undefined ? null : (
        <footer className={cn("flex flex-wrap items-center gap-items border-t px-group py-items", whenFolded)}>
          {footer}
        </footer>
      )}
    </section>
  )
}

export { PageAssistant, PageAssistantPanel }
export type { PageAssistantPanelProps, PageAssistantProps }

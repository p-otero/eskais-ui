"use client"

import { createContext, use, useMemo, useState, type ReactNode } from "react"

import type { CommandProps } from "@/components/ui/command"
import { CommandDialog, CommandDialogContent, type CommandDialogController } from "@/components/ui/command-dialog"
import { frameProps, type DialogButtonsProps } from "@/components/ui/dialog-window"
import { LazyRetry } from "@/components/ui/lazy-retry"
import type { NavigateTo } from "@/components/ui/shell-nav"
import type { ShellRouteSection } from "@/components/ui/shell-routes"
import type { ShellSearchBodyProps } from "@/components/ui/shell-search-body"
import { ShellSearchPending } from "@/components/ui/shell-search-pending"
import { LazyStatus, LoadStart, lazyModule, useLazyModules, type LazyModule } from "@/components/ui/use-lazy-module"

// Perf: the palette's list loads once the page is idle, or when it first opens; its dialog and trigger are here.
const bodyPart = lazyModule(() => import("@/components/ui/shell-search-body"), { start: LoadStart.idle })
const noParts: readonly LazyModule<unknown>[] = []

/** Modules a palette's command groups draw with, so its list shows whole once all are here. Keep the array stable. */
const ShellSearchPartsContext = createContext(noParts)

type ShellSearchLabels = {
  palette: string
  search: string
  searchPlaceholder?: string
  empty: string
  goTo: string
  failed: string
  retry: string
}

/** Whether the commands a search fills in are loading or failed, and what says so under the input. */
type ShellSearchStatus = { status: NonNullable<CommandProps["status"]>; text?: ReactNode }

type ShellSearchProps = {
  controller: CommandDialogController
  sections: readonly ShellRouteSection[]
  currentId: string | undefined
  navigate: NavigateTo
  labels: ShellSearchLabels
  commandGroups?: ReactNode
  onCommand?: (value: string, details: { event?: Event | undefined }) => unknown
  /** The search text, to control it. Without it, every open starts from `defaultQuery`. */
  query?: string
  /** The search text each open starts from, when `query` doesn't control it. Empty by default. */
  defaultQuery?: string
  onQueryChange?: CommandProps["onQueryChange"]
  status?: ShellSearchStatus
  /** Under the list, like key hints. Nothing by default. */
  footer?: ReactNode
} & DialogButtonsProps

function ShellSearchList(props: Omit<ShellSearchBodyProps, "typed">) {
  const { labels, sections, query, defaultQuery, footer } = props
  const parts = use(ShellSearchPartsContext)
  const modules = useMemo(() => [bodyPart, ...parts], [parts])
  const status = useLazyModules(modules)
  const [waited] = useState(status !== LazyStatus.ready)
  const [typed, setTyped] = useState(query ?? defaultQuery ?? "")
  const body = status === LazyStatus.ready ? bodyPart.loaded() : undefined
  if (body) return <body.ShellSearchBody {...props} typed={waited ? typed : undefined} />
  return (
    <ShellSearchPending
      labels={labels}
      typed={typed}
      onTyped={(text) => {
        setTyped(text)
      }}
      rows={sections.reduce((count, section) => count + section.routes.length, 0)}
      failure={
        status === LazyStatus.failed ? (
          <div className="p-inline">
            <LazyRetry modules={modules} labels={labels} />
          </div>
        ) : null
      }
      footer={footer}
    />
  )
}

function ShellSearch({
  controller,
  sections,
  currentId,
  navigate,
  labels,
  commandGroups,
  onCommand,
  query,
  defaultQuery,
  onQueryChange,
  status,
  footer,
  closeButton,
  maximizable,
  dialogLabels,
}: ShellSearchProps) {
  const run = (value: string, details: { event?: Event | undefined }) => {
    const ran = onCommand?.(value, details)
    return Promise.resolve(ran).then(() => controller.close())
  }
  const follow = (id: string) => {
    controller.close()
    navigate(id)
  }
  return (
    <CommandDialog controller={controller}>
      <CommandDialogContent title={labels.palette} {...frameProps({ closeButton, maximizable, dialogLabels })}>
        <ShellSearchList
          run={run}
          follow={follow}
          sections={sections}
          currentId={currentId}
          labels={labels}
          commandGroups={commandGroups}
          query={query}
          defaultQuery={defaultQuery}
          onQueryChange={onQueryChange}
          status={status}
          footer={footer}
        />
      </CommandDialogContent>
    </CommandDialog>
  )
}

export { ShellSearch, ShellSearchPartsContext }
export type { ShellSearchLabels, ShellSearchProps, ShellSearchStatus }

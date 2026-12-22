"use client"

import { Input } from "@ui-sdk/react/input"
import { SearchIcon } from "lucide-react"
import type { ReactNode } from "react"

import {
  commandFooterClassName,
  commandGroupLabelClassName,
  commandInputClassName,
  commandInputRowClassName,
} from "@/components/ui/command-host"

type ShellSearchPendingProps = {
  labels: { search: string; searchPlaceholder?: string; goTo: string }
  typed: string
  onTyped: (text: string) => void
  /** How many pages the list will show, so it takes their place from the start. */
  rows: number
  /** In place of the list, when it couldn't load. */
  failure: ReactNode
  footer: ReactNode
}

/** An open palette whose list hasn't loaded: the search already takes what is typed, over the space of the list. */
function ShellSearchPending({ labels, typed, onTyped, rows, failure, footer }: ShellSearchPendingProps) {
  return (
    <div data-slot="shell-search-pending" aria-busy={failure === null} className="flex w-full flex-col">
      <div data-slot="command-input-wrapper" className={commandInputRowClassName}>
        <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
        <Input
          aria-label={labels.search}
          placeholder={labels.searchPlaceholder}
          value={typed}
          onValueChange={onTyped}
          className={commandInputClassName}
        />
      </div>
      {failure ?? (
        <div aria-hidden="true" className="flex max-h-80 min-h-0 flex-col overflow-hidden p-inline">
          <div className={commandGroupLabelClassName}>{labels.goTo}</div>
          {Array.from({ length: Math.min(rows, 10) }, (_, row) => (
            <div key={row} className="flex h-control-sm shrink-0 items-center px-inset-item">
              <span className="h-3 w-1/3 rounded-sm bg-skeleton" />
            </div>
          ))}
        </div>
      )}
      {footer !== undefined && <div className={commandFooterClassName}>{footer}</div>}
    </div>
  )
}

export { ShellSearchPending }

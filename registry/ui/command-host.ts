"use client"

import { createContext } from "react"

type CommandHost = {
  /** Whether the dialog around the command list is open. */
  open: boolean
  /** Set when Escape should close the dialog instead of clearing the search or going back a page. */
  closeOnEscape?: (event: Event | undefined) => void
}

/** Set by CommandDialogContent, so a Command inside starts fresh on every open and Escape can close the dialog. */
const CommandHostContext = createContext<CommandHost | null>(null)

// Perf: a dialog draws its command list's look with these while the list itself loads.
const commandInputRowClassName = "flex items-center gap-inline border-b px-control-x"
const commandInputClassName =
  "h-control-lg w-full min-w-0 bg-transparent text-entry outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
const commandGroupLabelClassName = "px-inset-item py-inline text-xs font-medium text-muted-foreground"
const commandFooterClassName =
  "flex flex-wrap items-center gap-x-group gap-y-inline border-t px-control-x py-inset-item text-caption text-muted-foreground"

export {
  commandFooterClassName,
  commandGroupLabelClassName,
  CommandHostContext,
  commandInputClassName,
  commandInputRowClassName,
}
export type { CommandHost }

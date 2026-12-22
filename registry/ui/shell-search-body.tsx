"use client"

import { useState, type ReactNode } from "react"

import { RouteIcon } from "@/components/ui/shell-nav"
import type { ShellRouteSection } from "@/components/ui/shell-routes"
import type { ShellSearchLabels, ShellSearchStatus } from "@/components/ui/shell-search"
import { ShortcutHint } from "@/components/ui/shortcuts"
import {
  Command,
  CommandEmpty,
  CommandFooter,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandList,
  CommandStatus,
  createCommandController,
  type CommandProps,
} from "@/components/ui/command"
import { useTypedAhead } from "@/components/ui/use-typed-ahead"
import { OptionsStatus } from "@/lib/request-status"

const goToPrefix = "shell:go-to:"

type ShellSearchBodyProps = {
  run: (value: string, details: { event?: Event | undefined }) => Promise<unknown>
  follow: (id: string) => void
  sections: readonly ShellRouteSection[]
  currentId: string | undefined
  labels: ShellSearchLabels
  commandGroups?: ReactNode
  query?: string
  defaultQuery?: string
  onQueryChange?: CommandProps["onQueryChange"]
  status?: ShellSearchStatus
  footer?: ReactNode
  /** The search text the palette had before this loaded; nothing when it had loaded already. */
  typed?: string | undefined
}

/** The open palette of a `Shell`: its search, the pages and the app's command groups. */
function ShellSearchBody({
  run,
  follow,
  sections,
  currentId,
  labels,
  commandGroups,
  query,
  defaultQuery,
  onQueryChange,
  status,
  footer,
  typed,
}: ShellSearchBodyProps) {
  const [controller] = useState(createCommandController)
  const input = useTypedAhead(controller, typed)
  return (
    <Command
      controller={controller}
      onAction={run}
      query={query}
      defaultQuery={defaultQuery}
      onQueryChange={onQueryChange}
      status={status?.status}
    >
      <CommandInput ref={input} aria-label={labels.search} placeholder={labels.searchPlaceholder} />
      {status === undefined ? null : <CommandStatus>{status.text}</CommandStatus>}
      <CommandEmpty>{status?.status === OptionsStatus.loading ? null : labels.empty}</CommandEmpty>
      <CommandList>
        <CommandGroup>
          <CommandGroupLabel>{labels.goTo}</CommandGroupLabel>
          {sections.flatMap((section) =>
            section.routes.map((route) => {
              const current = route.id === currentId
              return (
                <CommandItem
                  key={route.id}
                  value={`${goToPrefix}${route.id}`}
                  href={route.href}
                  onFollow={() => {
                    follow(route.id)
                  }}
                  label={route.label}
                  keywords={[
                    ...(route.keywords ?? []),
                    ...(route.shortLabel === undefined ? [] : [route.shortLabel]),
                    ...(section.label === undefined ? [] : [section.label]),
                  ]}
                  aria-current={current ? "page" : undefined}
                  data-current={current ? "" : undefined}
                  className="group/shell-command"
                >
                  {route.icon && (
                    <CommandItemIcon>
                      <RouteIcon route={route} />
                    </CommandItemIcon>
                  )}
                  <span className="min-w-0 flex-1 truncate">{route.label}</span>
                  {route.shortcut === undefined ? null : <ShortcutHint keys={route.shortcut} />}
                  <span
                    aria-hidden="true"
                    data-slot="shell-command-current"
                    className="hidden size-1.5 shrink-0 rounded-full bg-primary group-data-current/shell-command:block in-data-highlighted:bg-current"
                  />
                </CommandItem>
              )
            }),
          )}
        </CommandGroup>
        {commandGroups}
      </CommandList>
      {footer !== undefined && <CommandFooter>{footer}</CommandFooter>}
    </Command>
  )
}

export { ShellSearchBody }
export type { ShellSearchBodyProps }

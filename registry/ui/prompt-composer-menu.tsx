"use client"

import {
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuEmpty,
  TriggerMenuHint,
  TriggerMenuItem,
  TriggerMenuList,
  TriggerMenuStatus,
  type TriggerDefinition,
  type TriggerMenuData,
  type TriggerMenuDataItem,
} from "@ui-sdk/react/trigger-menu"
import type { ReactNode } from "react"

// Workaround: the visible entries' type also allows groups, separators and plain strings, which these triggers never return.
const isDataItem = (entry: TriggerMenuData<unknown>[number]): entry is TriggerMenuDataItem<unknown> =>
  typeof entry === "object" && "value" in entry

type PromptComposerMenuProps = {
  triggers: TriggerDefinition[]
  /** The line under a suggestion, keyed by trigger and value. */
  descriptions: ReadonlyMap<string, string>
  onCommand?: (command: string, args: Record<string, string>) => void
  empty: ReactNode
}

/** The suggestions `@` and `/` open at the caret, inside the composer's token input. */
function PromptComposerMenu({ triggers, descriptions, onCommand, empty }: PromptComposerMenuProps) {
  return (
    <TriggerMenu
      triggers={triggers}
      onSelect={(value, details) => {
        if (details.trigger === "/") onCommand?.(value, details.arguments)
      }}
    >
      <TriggerMenuHint className="text-muted-foreground" />
      <TriggerMenuContent
        side="top"
        align="start"
        sideOffset={4}
        // oxlint-disable-next-line eskais/scroll-area -- the mention and command menus, floating like dropdown-menu's
        className="max-h-(--available-height) w-72 overflow-y-auto surface-floating p-inline"
      >
        <TriggerMenuStatus className="sr-only" />
        <TriggerMenuEmpty className="px-inset-item py-inset-item text-body-sm text-muted-foreground not-data-empty:hidden">
          {empty}
        </TriggerMenuEmpty>
        <TriggerMenuList className="flex flex-col aria-busy:opacity-60">
          {(state) =>
            state.items.filter(isDataItem).map((item) => {
              const value = String(item.value)
              const hint = descriptions.get(`${state.trigger ?? ""}${value}`)
              return (
                <TriggerMenuItem
                  key={value}
                  value={item.value}
                  label={item.label}
                  className="flex min-h-control-sm cursor-default flex-col justify-center rounded-control px-inset-item py-inset-chip text-body-sm outline-none select-none data-disabled:opacity-50 data-highlighted:item-highlight"
                >
                  <span className="truncate">{state.trigger === "/" ? `/${item.label}` : item.label}</span>
                  {hint && <span className="truncate text-caption text-muted-foreground">{hint}</span>}
                </TriggerMenuItem>
              )
            })
          }
        </TriggerMenuList>
      </TriggerMenuContent>
    </TriggerMenu>
  )
}

export { PromptComposerMenu }

"use client"

import {
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuEmpty,
  TriggerMenuHint,
  TriggerMenuItem,
  TriggerMenuItemIcon,
  TriggerMenuList,
  TriggerMenuStatus,
  type TriggerDefinition,
  type TriggerMenuData,
  type TriggerMenuDataItem,
} from "@ui-sdk/react/trigger-menu"

import { PromptMentionTile, pictured } from "@/components/ui/prompt-composer-mention"
import type { PromptCommand, PromptComposerLabels, PromptMention } from "@/components/ui/prompt-composer-model"

// Workaround: the visible entries' type also allows groups, separators and plain strings, which these triggers never return.
const isDataItem = (entry: TriggerMenuData<unknown>[number]): entry is TriggerMenuDataItem<unknown> =>
  typeof entry === "object" && "value" in entry

type PromptComposerMenuProps = {
  triggers: TriggerDefinition[]
  mentionFor: (value: string) => PromptMention | undefined
  commands: readonly PromptCommand[] | undefined
  onCommand?: (command: string, args: Record<string, string>) => void
  labels: PromptComposerLabels
}

/** The suggestions `@` and `/` open at the caret, inside the composer's token input. */
function PromptComposerMenu({ triggers, mentionFor, commands, onCommand, labels }: PromptComposerMenuProps) {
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
          {labels.noMatches}
        </TriggerMenuEmpty>
        <TriggerMenuList className="flex flex-col aria-busy:opacity-60">
          {(state) => {
            const items = state.items.filter(isDataItem)
            const isCommand = state.trigger === "/"
            const withPictures = !isCommand && items.some((item) => pictured(mentionFor(String(item.value))))
            return items.map((item) => {
              const value = String(item.value)
              const mention = isCommand ? undefined : mentionFor(value)
              const hint = (isCommand ? commands?.find((command) => command.value === value) : mention)?.description
              return (
                <TriggerMenuItem
                  key={value}
                  value={item.value}
                  label={item.label}
                  className="flex min-h-control-sm cursor-default items-center gap-items rounded-control px-inset-item py-inset-chip text-body-sm outline-none select-none data-disabled:opacity-50 data-highlighted:item-highlight"
                >
                  {withPictures && (
                    <TriggerMenuItemIcon className="shrink-0">
                      <PromptMentionTile mention={mention} />
                    </TriggerMenuItemIcon>
                  )}
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{isCommand ? `/${item.label}` : item.label}</span>
                    {mention?.kind && <span className="sr-only">, {labels.mentionKind(mention.kind)}</span>}
                    {hint && <span className="truncate text-caption text-muted-foreground">{hint}</span>}
                  </span>
                </TriggerMenuItem>
              )
            })
          }}
        </TriggerMenuList>
      </TriggerMenuContent>
    </TriggerMenu>
  )
}

export { PromptComposerMenu }

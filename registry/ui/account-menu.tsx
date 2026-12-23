"use client"

import { use, useState, type ReactNode } from "react"
import { ChevronsUpDownIcon } from "lucide-react"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { ConfirmDialog, type ConfirmDialogLabels } from "@/components/ui/confirm-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuGroupLabel,
  DropdownMenuItem,
  DropdownMenuItemIcon,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { SidebarRailContext } from "@/components/ui/sidebar-rail"
import type { Tone } from "@/lib/tone"
import { cn } from "@/lib/utils"

type AccountUser = {
  name: string
  email?: string
  /** The avatar's image; the initials show until it loads, and instead of it when it fails. */
  avatarSrc?: string
  /** Two letters from `name` by default. */
  initials?: string
}

type AccountMenuItem = {
  value: string
  label: ReactNode
  /** A lucide icon element, like `<MonitorSmartphoneIcon />`. */
  icon?: ReactNode
  /** Runs when the item is chosen; a returned Promise keeps it pending and the menu open until it settles. */
  onSelect?: () => unknown
  disabled?: boolean
}

type AccountMenuSignOutConfirm = {
  title: ReactNode
  description?: ReactNode
  /** What a person approves when an agent signs out, like "Signs you out of this device". */
  agentConfirm: string
  labels: ConfirmDialogLabels
}

type AccountMenuLabels = {
  /** Names the trigger, from the user's name, so the visible name stays part of it. */
  trigger: (name: string) => string
}

const accountMenuLabels: AccountMenuLabels = {
  trigger: (name) => `Account: ${name}`,
}

export const AccountMenuPlacement = { topbar: "topbar", sidebar: "sidebar" } as const
export type AccountMenuPlacement = (typeof AccountMenuPlacement)[keyof typeof AccountMenuPlacement]

type AccountMenuProps = {
  user: AccountUser
  /** The user's role, as a Badge in the menu's header. */
  roleLabel?: ReactNode
  roleTone?: Tone
  /** App entries above sign-out, like Devices, Security or Invite. */
  items?: readonly AccountMenuItem[]
  /** Signs out; a returned Promise keeps the item, or the confirmation, pending until it settles. */
  onSignOut: () => unknown
  /** Asks before signing out; the confirm button then needs a person's approval for an agent. */
  confirmSignOut?: AccountMenuSignOutConfirm
  labels: Partial<AccountMenuLabels> & { signOut: ReactNode }
  /**
   * `sidebar` fills a Sidebar's `footer`: the name and email beside the avatar, the menu above it, and only the avatar
   * (named in a tooltip) in the icon rail, where the rest of the footer hides.
   */
  placement?: AccountMenuPlacement
  className?: string
}

const noItems: readonly AccountMenuItem[] = []

const nameSuffix = /^(?:jr|sr|i{2,3}|iv|v|phd|md)\.?$/iu

function firstGrapheme(word: string) {
  if (typeof Intl.Segmenter !== "function") return Array.from(word)[0] ?? ""
  return (
    new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(word)[Symbol.iterator]().next().value?.segment ??
    ""
  )
}

function initialsOf(name: string) {
  const words = name
    .trim()
    .split(/[\s,]+/u)
    .filter((word, index) => word !== "" && (index === 0 || !nameSuffix.test(word)))
  const letters = words.length > 1 ? [words[0]!, words.at(-1)!] : words
  return letters.map(firstGrapheme).join("").toLocaleUpperCase()
}

export const AccountAvatarSize = { sm: "sm", default: "default" } as const
export type AccountAvatarSize = (typeof AccountAvatarSize)[keyof typeof AccountAvatarSize]

function AccountAvatar({ user, size }: { user: AccountUser; size: AccountAvatarSize }) {
  return (
    <Avatar size={size} aria-hidden="true">
      {user.avatarSrc === undefined ? null : <AvatarImage src={user.avatarSrc} alt="" />}
      <AvatarFallback>{user.initials ?? initialsOf(user.name)}</AvatarFallback>
    </Avatar>
  )
}

function AccountMenu({
  user,
  roleLabel,
  roleTone = "neutral",
  items = noItems,
  onSignOut,
  confirmSignOut,
  labels: overrides,
  placement = "topbar",
  className,
}: AccountMenuProps) {
  const labels = { ...accountMenuLabels, ...overrides }
  const [confirming, setConfirming] = useState(false)
  const rail = use(SidebarRailContext)
  const inSidebar = placement === AccountMenuPlacement.sidebar
  const name = labels.trigger(user.name)
  return (
    <>
      <DropdownMenu>
        {inSidebar ? (
          <DropdownMenuTrigger
            variant="ghost"
            aria-label={name}
            data-sidebar-rail=""
            tooltip={rail ? { content: name, side: "end" } : false}
            className={cn(
              "h-control-lg w-full justify-start gap-items px-inline text-start font-normal group-data-collapsed/sidebar:justify-center group-data-collapsed/sidebar:px-0",
              className,
            )}
          >
            <AccountAvatar user={user} size="sm" />
            <span className="flex min-w-0 flex-1 flex-col group-data-collapsed/sidebar:hidden">
              <span data-slot="account-menu-name" className="truncate text-body font-medium">
                {user.name}
              </span>
              {user.email === undefined ? null : (
                <span className="truncate text-caption text-muted-foreground">{user.email}</span>
              )}
            </span>
            <ChevronsUpDownIcon className="size-4 shrink-0 text-muted-foreground group-data-collapsed/sidebar:hidden" />
          </DropdownMenuTrigger>
        ) : (
          <DropdownMenuTrigger
            variant="ghost"
            aria-label={name}
            className={cn("max-w-56 gap-items ps-inline narrow:pe-inline", className)}
          >
            <AccountAvatar user={user} size="sm" />
            <span data-slot="account-menu-name" className="min-w-0 truncate narrow:hidden">
              {user.name}
            </span>
          </DropdownMenuTrigger>
        )}
        <DropdownMenuContent
          side={inSidebar ? (rail ? "end" : "top") : undefined}
          align={inSidebar ? "start" : "end"}
          className={cn("w-64 max-w-(--available-width)", inSidebar && !rail && "min-w-(--anchor-width)")}
        >
          <DropdownMenuGroup>
            <DropdownMenuGroupLabel
              render={(part) => <div {...part} data-slot="account-menu-header" />}
              className="flex items-center gap-items px-inset-item py-inset-item text-body-sm font-normal text-foreground"
            >
              <AccountAvatar user={user} size="default" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{user.name}</span>
                {user.email === undefined ? null : (
                  <span className="truncate text-caption text-muted-foreground">{user.email}</span>
                )}
              </span>
              {roleLabel === undefined ? null : (
                <Badge data-slot="account-menu-role" tone={roleTone} className="shrink-0">
                  {roleLabel}
                </Badge>
              )}
            </DropdownMenuGroupLabel>
            {items.map((item) => (
              <DropdownMenuItem
                key={item.value}
                value={item.value}
                disabled={item.disabled}
                onSelect={() => item.onSelect?.()}
              >
                {item.icon === undefined ? null : <DropdownMenuItemIcon>{item.icon}</DropdownMenuItemIcon>}
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            value="sign-out"
            onSelect={() => {
              if (!confirmSignOut) return onSignOut()
              setConfirming(true)
              return undefined
            }}
          >
            {labels.signOut}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {confirmSignOut === undefined ? null : (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={confirmSignOut.title}
          description={confirmSignOut.description}
          labels={confirmSignOut.labels}
          agentConfirm={confirmSignOut.agentConfirm}
          onConfirm={() => onSignOut()}
        />
      )}
    </>
  )
}

export { AccountMenu, accountMenuLabels }
export type { AccountMenuItem, AccountMenuLabels, AccountMenuProps, AccountMenuSignOutConfirm, AccountUser }

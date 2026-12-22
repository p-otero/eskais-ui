"use client"

import { DecisionKind, type Decision } from "@eskais/app-sdk"
import { type Tenant, type TenantRecord } from "@eskais/app-sdk/settings"
import { actionLabelsOf, tenantLabelsOf } from "@eskais/app-sdk"
import { useLabels } from "@eskais/app-sdk/react"
import { useTenant } from "@eskais/app-sdk/settings/react"
import { createParts } from "@ui-sdk/react/primitive"
import { ChevronsUpDownIcon, PlusIcon } from "lucide-react"
import { use, useMemo, type ReactNode } from "react"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuGroupLabel,
  DropdownMenuItem,
  DropdownMenuItemIcon,
  DropdownMenuItemIndicator,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { navTenantSwitcher, type NavTenantSwitcherHandle } from "@/components/ui/nav-tenant-switcher-primitive"
import { SidebarRailContext } from "@/components/ui/sidebar-rail"
import { cn } from "@/lib/utils"

function decisionReason(decision: Decision): string | undefined {
  return decision.kind === DecisionKind.allowed ? undefined : decision.reason
}

const { Root: SwitcherRoot } = createParts(navTenantSwitcher, { root: "div" })

/**
 * Where the switcher sits: `topbar`, a header or `NavShell`'s `actions`, with the active tenant's mark and name (the
 * name hidden on a narrow screen); `sidebar`, a Sidebar's `header` at its full width, only the mark (named in a
 * tooltip) in the icon rail.
 */
const TenantSwitcherPlacement = { topbar: "topbar", sidebar: "sidebar" } as const
type TenantSwitcherPlacement = (typeof TenantSwitcherPlacement)[keyof typeof TenantSwitcherPlacement]

type NavTenantSwitcherProps<T extends TenantRecord = TenantRecord, Values = undefined> = {
  /** The app's `defineTenant(…)`. */
  tenant: Tenant<T, Values>
  placement?: TenantSwitcherPlacement
  /** The switcher's accessible name. Default the catalog's `tenant.label`. */
  label?: string
  labels?: { /** The create item's text. Default the catalog's `tenant.create`. */ create?: ReactNode }
  /**
   * Shows the create item, which runs it: open the app's form, which calls `useTenant(tenant).create(…)`. Only while
   * the tenant's `checkCreate` allows it.
   */
  onCreate?: () => unknown
  className?: string
}

const whitespace = /\s+/u

function initialsOf(name: string) {
  const words = name.trim().split(whitespace).filter(Boolean)
  const letters = words.length > 1 ? [words[0]!, words.at(-1)!] : words
  return letters
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toLocaleUpperCase()
}

function TenantMark({ tenant }: { tenant: TenantRecord | undefined }) {
  return (
    <Avatar size="sm" aria-hidden="true" className="rounded-md">
      {tenant?.logo === undefined ? null : <AvatarImage src={tenant.logo} alt="" />}
      <AvatarFallback className="rounded-md">{tenant ? initialsOf(tenant.name) : ""}</AvatarFallback>
    </Avatar>
  )
}

/**
 * The user's tenants in a menu, the active one checked: choosing one switches the app to it, through
 * `useTenant(tenant).switchTo`, and every cached read of the other tenant is dropped before it shows. Agents use its
 * group: `switch("Acme")` (an id or a name) and `create("New team")`; a tenant the user doesn't belong to, or one
 * `canSwitch` refuses, fails with why.
 */
function NavTenantSwitcher<T extends TenantRecord, Values>({
  tenant,
  placement = TenantSwitcherPlacement.topbar,
  label,
  labels: own,
  onCreate,
  className,
}: NavTenantSwitcherProps<T, Values>) {
  const state = useTenant(tenant)
  const labels = useLabels(actionLabelsOf)
  const words = useLabels(tenantLabelsOf)
  const rail = use(SidebarRailContext)
  const { tenants, active, activeId, checkSwitch, switchTo, checkCreate, create } = state
  const inSidebar = placement === TenantSwitcherPlacement.sidebar
  const name = label ?? words.label
  const triggerName = active ? words.current(active.name) : name
  const canCreate = checkCreate().kind === DecisionKind.allowed
  const items = useMemo(
    () =>
      (tenants ?? []).map((entry) => ({
        value: entry.id,
        label: entry.name,
        active: entry.id === activeId,
        ...(entry.role === undefined ? {} : { role: entry.role }),
      })),
    [tenants, activeId],
  )

  const handle: NavTenantSwitcherHandle = {
    refusal: labels.refusal,
    tenants: () => items,
    refuse: (target) =>
      typeof target === "string" ? decisionReason(checkSwitch(target)) : words.unknown(String(target)),
    switch(target) {
      if (typeof target === "string") void switchTo(target)
    },
    refuseCreate: () => decisionReason(checkCreate()),
    create(title) {
      void create({ name: title })
    },
  }

  return (
    <SwitcherRoot
      handle={handle}
      active={activeId ?? null}
      aria-label={name}
      className={cn("flex min-w-0", inSidebar && "w-full", className)}
    >
      <DropdownMenu>
        {inSidebar ? (
          <DropdownMenuTrigger
            variant="ghost"
            aria-label={triggerName}
            data-sidebar-rail=""
            tooltip={rail ? { content: triggerName, side: "end" } : false}
            className="h-control-lg w-full justify-start gap-items px-inline text-start font-normal group-data-collapsed/sidebar:justify-center group-data-collapsed/sidebar:px-0"
          >
            <TenantMark tenant={active} />
            <span className="flex min-w-0 flex-1 flex-col group-data-collapsed/sidebar:hidden">
              <span data-slot="nav-tenant-switcher-name" className="truncate text-body font-medium">
                {active?.name ?? name}
              </span>
              {active?.role === undefined ? null : (
                <span className="truncate text-caption text-muted-foreground">{active.role}</span>
              )}
            </span>
            <ChevronsUpDownIcon className="size-4 shrink-0 text-muted-foreground group-data-collapsed/sidebar:hidden" />
          </DropdownMenuTrigger>
        ) : (
          <DropdownMenuTrigger
            variant="ghost"
            aria-label={triggerName}
            className="max-w-56 gap-items ps-inline narrow:pe-inline"
          >
            <TenantMark tenant={active} />
            <span data-slot="nav-tenant-switcher-name" className="min-w-0 truncate narrow:hidden">
              {active?.name ?? name}
            </span>
            <ChevronsUpDownIcon className="size-4 shrink-0 text-muted-foreground narrow:hidden" />
          </DropdownMenuTrigger>
        )}
        <DropdownMenuContent
          side={inSidebar ? (rail ? "end" : "bottom") : undefined}
          align="start"
          className={cn("w-64 max-w-(--available-width)", inSidebar && !rail && "min-w-(--anchor-width)")}
        >
          <DropdownMenuGroup>
            <DropdownMenuGroupLabel>{name}</DropdownMenuGroupLabel>
            {tenants === undefined ? (
              <DropdownMenuItem value="loading" disabled>
                {state.error ? words.failed : words.loading}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuRadioGroup
                value={activeId ?? null}
                onValueChange={(value, details) => {
                  if (checkSwitch(value).kind !== DecisionKind.allowed) {
                    details.cancel()
                    return
                  }
                  void switchTo(value)
                }}
              >
                {tenants.map((entry) => (
                  <DropdownMenuRadioItem key={entry.id} value={entry.id} label={entry.name} closeOnSelect>
                    <DropdownMenuItemIndicator />
                    <TenantMark tenant={entry} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate">{entry.name}</span>
                      {entry.role === undefined ? null : (
                        <span className="truncate text-caption text-muted-foreground">{entry.role}</span>
                      )}
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            )}
          </DropdownMenuGroup>
          {onCreate === undefined || !canCreate ? null : (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem value="create-tenant" onSelect={() => onCreate()}>
                <DropdownMenuItemIcon>
                  <PlusIcon />
                </DropdownMenuItemIcon>
                {own?.create ?? words.create}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </SwitcherRoot>
  )
}

export { NavTenantSwitcher, TenantSwitcherPlacement }
export type { NavTenantSwitcherProps }

"use client"

import type { ChangeDetails } from "@ui-sdk/core"
import { createParts } from "@ui-sdk/react/primitive"
import { useState, type ReactNode } from "react"
import { PanelLeftIcon } from "lucide-react"

import { Button, buttonVariants } from "@/components/ui/button"
import type { SidebarDrawerProps } from "@/components/ui/sidebar-drawer"
import { askFor, LoadStart, lazyModule } from "@/components/ui/use-lazy-module"
import { useLazyTrigger } from "@/components/ui/use-lazy-trigger"
import {
  createSidebarController,
  sidebar,
  type SidebarCollapsedChangeReason,
  type SidebarController,
} from "@/components/ui/sidebar-primitive"
import {
  SidebarGroup,
  SidebarItem,
  SidebarRailContext,
  type SidebarGroupProps,
  type SidebarItemProps,
} from "@/components/ui/sidebar-items"
import {
  defaultNarrowQuery,
  setSidebarDrawerOpen,
  SidebarTrigger,
  sidebarLabels,
  useSidebarDrawerOpen,
  type SidebarLabels,
  type SidebarTriggerProps,
} from "@/components/ui/sidebar-trigger"
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@/components/ui/scroll-area"
import { SidebarBrand, type SidebarBrandProps } from "@/components/ui/sidebar-brand"
import { ControlTooltip } from "@/components/ui/tooltip"
import { useMediaQuery } from "@/components/ui/use-media-query"
import { cn, cssVars } from "@/lib/utils"
import { useSidebarState, type SidebarState, type SidebarStateOptions } from "@/components/ui/use-sidebar-state"

const { Root: SidebarRoot, Trigger: SidebarToggle } = createParts(sidebar, { root: "nav", trigger: "button" })

/** What a collapsed sidebar leaves: a rail of icons, or nothing. */
export const SidebarCollapse = { rail: "rail", hide: "hide" } as const
export type SidebarCollapse = (typeof SidebarCollapse)[keyof typeof SidebarCollapse]
export const SidebarDensity = { default: "default", compact: "compact" } as const
export type SidebarDensity = (typeof SidebarDensity)[keyof typeof SidebarDensity]

/** `"default"`, `"compact"`, or any CSS length or `var()`, like `"var(--gap-items)"` or `"0.25rem"`. */
type SidebarGroupSpacing = SidebarDensity | (string & {})

type SidebarProps = {
  label: string
  /**
   * The sidebar's own density, apart from the page's: `"compact"` tightens its items, spacing and type and narrows
   * it, `"default"` keeps the default density inside a compact page. Follows the page when left out.
   */
  density?: SidebarDensity
  /**
   * The space between groups (`--sidebar-group-gap`). `"default"` is `gap-group`, `"compact"` is `gap-items`; a
   * length or `var()` sets it exactly. Lists of collapsible groups keep 1px unless it's a length.
   */
  groupGap?: SidebarGroupSpacing
  /**
   * The height of the groups' headers (`--sidebar-group-header-height`). `"default"` keeps a label's line and a
   * collapsible group's trigger at the control height; `"compact"` tightens the label's line and makes the trigger
   * `control-height-sm`; a length or `var()` gives both that height.
   */
  groupHeaderHeight?: SidebarGroupSpacing
  collapsed?: boolean
  defaultCollapsed?: boolean
  onCollapsedChange?: (collapsed: boolean, details: ChangeDetails<SidebarCollapsedChangeReason>) => void
  collapsible?: boolean
  /**
   * What collapsing does on wide screens: `rail` keeps the items as icons with tooltips; `hide` slides the sidebar
   * away, for items without icons, like a docs sidebar. Hidden, it has no toggle of its own, so pair it with a
   * SidebarTrigger elsewhere.
   */
  collapse?: SidebarCollapse
  /**
   * `false` when a SidebarTrigger elsewhere, like in a Topbar's `leading`, takes the place of the sidebar's own
   * buttons: the collapse toggle in its header and, on narrow screens, the drawer button.
   */
  trigger?: boolean
  /** Whether the sidebar renders its drawer button on narrow screens. Follows `trigger` by default. */
  narrowTrigger?: boolean
  controller?: SidebarController
  narrowQuery?: string
  /**
   * At the top, usually a `SidebarBrand`: it stays in the icon rail (a SidebarBrand shrinks to its icon) and heads the
   * narrow drawer.
   */
  brand?: ReactNode
  /** Below the brand, like a caption or a search. Hidden in the icon rail. */
  header?: ReactNode
  /**
   * At the bottom, like an `AccountMenu placement="sidebar"` or a plan. In the icon rail only what carries
   * `data-sidebar-rail` stays, with what's inside it and the elements around it: the account menu's avatar does.
   * Give it to an element built for the rail's width, like an icon button; everything else hides there.
   */
  footer?: ReactNode
  labels?: Partial<SidebarLabels>
  className?: string
  children: ReactNode
}

// Perf: the drawer the sidebar becomes on narrow screens loads there, and only there.
const inlineSidebar = { SidebarDrawer: ({ children }: SidebarDrawerProps) => children }

// Spec: a drawer whose chunk failed to load leaves the sidebar in the page, so a narrow screen can still navigate.
const drawerPart = lazyModule(() => import("@/components/ui/sidebar-drawer").catch(() => inlineSidebar), {
  start: LoadStart.used,
})

// Spec: closed, a drawer is only its button, which is there from the first render; pressed before the drawer is here,
// it opens as it arrives.
function SidebarDrawer(props: SidebarDrawerProps) {
  const { loaded, trigger } = useLazyTrigger(drawerPart, {
    onPress: () => {
      props.onOpenChange(true)
    },
  })
  askFor(drawerPart)
  if (loaded !== undefined) return <loaded.SidebarDrawer {...props} />
  if (!props.narrowTrigger) return null
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={props.labels.open}
      aria-haspopup="dialog"
      aria-expanded={false}
      className={props.className}
      {...trigger}
    >
      <PanelLeftIcon />
    </Button>
  )
}

const surfaceClassName = "group/sidebar flex min-h-0 flex-col gap-group text-foreground"

const railFooterClassName = cn(
  "flex min-w-0 flex-col gap-items",
  "group-data-collapsed/sidebar:**:[&:not([data-sidebar-rail],[data-sidebar-rail]_*,:has([data-sidebar-rail]))]:hidden group-data-collapsed/sidebar:not-has-[[data-sidebar-rail]]:hidden",
)

function exactValue(spacing: SidebarGroupSpacing | undefined) {
  return spacing === undefined || spacing === SidebarDensity.default || spacing === SidebarDensity.compact
    ? undefined
    : spacing
}

function sidebarScale(
  density: SidebarDensity | undefined,
  groupGap: SidebarGroupSpacing | undefined,
  groupHeaderHeight: SidebarGroupSpacing | undefined,
) {
  return {
    "data-density": density,
    "data-group-gap": groupGap === SidebarDensity.compact ? groupGap : undefined,
    "data-group-header": groupHeaderHeight === SidebarDensity.compact ? groupHeaderHeight : undefined,
    style: cssVars({
      "--sidebar-group-gap": exactValue(groupGap),
      "--sidebar-group-header-height": exactValue(groupHeaderHeight),
    }),
  }
}

function Sidebar({
  label,
  density,
  groupGap,
  groupHeaderHeight,
  collapsed: collapsedProp,
  defaultCollapsed = false,
  onCollapsedChange,
  collapsible = true,
  collapse = "rail",
  controller,
  narrowQuery = defaultNarrowQuery,
  trigger = true,
  narrowTrigger = trigger,
  brand,
  header,
  footer,
  labels: labelOverrides,
  className,
  children,
}: SidebarProps) {
  const labels = { ...sidebarLabels, ...labelOverrides }
  const narrow = useMediaQuery(narrowQuery)
  const [ownCollapsed, setOwnCollapsed] = useState(defaultCollapsed)
  const [ownDrawerOpen, setOwnDrawerOpen] = useState(false)
  const sharedDrawerOpen = useSidebarDrawerOpen(controller, narrowQuery)
  const drawerOpen = controller ? sharedDrawerOpen : ownDrawerOpen
  const setDrawerOpen = (open: boolean) => {
    if (controller) setSidebarDrawerOpen(controller, open)
    else setOwnDrawerOpen(open)
  }
  const collapsed = collapsible && !narrow && (collapsedProp ?? ownCollapsed)
  const rail = collapsed && collapse === SidebarCollapse.rail
  const scale = sidebarScale(density, groupGap, groupHeaderHeight)
  const toggle = collapsible && trigger && (
    <ControlTooltip label={collapsed ? labels.expand : labels.collapse}>
      <SidebarToggle
        aria-label={collapsed ? labels.expand : labels.collapse}
        className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "rtl:[&_svg]:-scale-x-100")}
      >
        <PanelLeftIcon />
      </SidebarToggle>
    </ControlTooltip>
  )

  const body = (
    <ScrollArea className="flex min-h-0 flex-1 flex-col">
      <ScrollAreaViewport aria-label={label} className="h-auto min-h-0 flex-1">
        <ScrollAreaContent className="flex flex-col gap-(--sidebar-group-gap,var(--gap-group)) not-has-[>:not([data-collapsible])]:gap-(--sidebar-group-gap,1px) group-data-[group-gap=compact]/sidebar:has-[>:not([data-collapsible])]:gap-(--sidebar-group-gap,var(--gap-items))">
          {children}
        </ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar>
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
    </ScrollArea>
  )

  if (narrow)
    return (
      <SidebarDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        narrowTrigger={narrowTrigger}
        labels={labels}
        className={className}
        density={density}
        brand={brand}
        label={label}
      >
        <SidebarRoot aria-label={label} collapsed={false} {...scale} className={cn(surfaceClassName, "flex-1")}>
          {header}
          {body}
          {footer}
        </SidebarRoot>
      </SidebarDrawer>
    )

  return (
    <SidebarRoot
      aria-label={label}
      data-collapse={collapse}
      {...scale}
      collapsed={collapsed}
      controller={controller}
      onCollapsedChange={(next, details) => {
        onCollapsedChange?.(next, details)
        if (!details.canceled) setOwnCollapsed(next)
      }}
      className={cn(
        surfaceClassName,
        // oxlint-disable-next-line shadcn/no-arbitrary-values, eskais/no-layout-transition -- the rail narrows on a press, and the main column follows it by design
        "h-full w-(--sidebar-width) shrink-0 overflow-hidden border-e bg-muted/(--glass-opacity) p-items backdrop-surface transition-[width] duration-panel ease-standard data-collapsed:w-(--sidebar-rail-width) motion-reduce:transition-none",
        collapse === SidebarCollapse.hide &&
          "data-collapsed:invisible data-collapsed:w-0 data-collapsed:border-e-0 data-collapsed:px-0",
        className,
      )}
    >
      <SidebarRailContext value={rail}>
        {brand === undefined ? (
          <div
            data-slot="sidebar-header"
            className="flex items-center gap-inline group-data-collapsed/sidebar:flex-col"
          >
            <div className="min-w-0 flex-1 group-data-collapsed/sidebar:hidden">{header}</div>
            {toggle}
          </div>
        ) : (
          <div data-slot="sidebar-header" className="flex min-w-0 flex-col gap-items">
            <div className="flex min-w-0 items-center gap-inline group-data-collapsed/sidebar:flex-col">
              <div
                data-slot="sidebar-brand-container"
                className="flex min-w-0 flex-1 group-data-collapsed/sidebar:w-full"
              >
                {brand}
              </div>
              {toggle}
            </div>
            {header !== undefined && <div className="min-w-0 group-data-collapsed/sidebar:hidden">{header}</div>}
          </div>
        )}
        {body}
        {footer !== undefined && (
          <div data-slot="sidebar-footer" className={railFooterClassName}>
            {footer}
          </div>
        )}
      </SidebarRailContext>
    </SidebarRoot>
  )
}

export {
  createSidebarController,
  Sidebar,
  SidebarBrand,
  SidebarGroup,
  SidebarItem,
  sidebarLabels,
  SidebarTrigger,
  useSidebarState,
}
export type { SidebarBrandProps }
export type { SidebarState, SidebarStateOptions }
export type { SidebarController, SidebarGroupSpacing, SidebarLabels, SidebarProps }
export type { SidebarTriggerProps }
export type { SidebarGroupProps, SidebarItemProps }

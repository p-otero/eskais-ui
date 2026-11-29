"use client"

import { memo, type ComponentProps, type ReactElement, type ReactNode } from "react"
import { EllipsisIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ButtonLink } from "@/components/ui/button-link"
import { LiquidLens } from "@/components/ui/liquid-lens"
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuLinkIcon,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "@/components/ui/navigation-menu"
import { trackMobileNav } from "@/components/ui/use-mobile-nav-height"
import { cn, cssVars } from "@/lib/utils"

type MobileNavItem = {
  label: string
  href?: string
  /** Shown above the label; decorative, so the label names the link. */
  icon: ReactNode
  current?: boolean
  /** A short count or mark on the icon, like 3. It joins the link's name. */
  badge?: ReactNode
  /** Your router's link, like `<Link to="/inbox" />`. Wins over `renderLink`. */
  render?: ReactElement<Record<string, unknown>>
}

type MobileNavAction = {
  /** Its name, shown in a tooltip. */
  label: string
  icon: ReactNode
  /** With a press handler it is a button, with an `href` a link. */
  onClick?: () => void
  href?: string
}

type MobileNavVariant = "bar" | "floating"
type MobileNavMaterial = "surface" | "liquid"

type MobileNavProps = Omit<ComponentProps<"nav">, "children" | "defaultValue"> & {
  /** Names the `<nav>` landmark. */
  label: string
  /**
   * The routes in the bar. The bar has five slots: up to five routes fill them when there is no `overflow`. With
   * `overflow`, or more than five routes, the first four stay in the bar and the fifth slot is More, which opens the
   * rest of `items` and then `overflow`. A floating bar without an `action` keeps five routes beside More.
   */
  items: readonly MobileNavItem[]
  /** Links that only open from More, above the bar. */
  overflow?: readonly MobileNavItem[]
  moreLabel?: string
  moreIcon?: ReactNode
  renderLink?: (item: MobileNavItem) => ReactElement<Record<string, unknown>> | undefined
  /** Shows the bar at every width, not only on narrow screens. */
  always?: boolean
  /** `bar` spans the bottom edge; `floating` is an inset pill above the home indicator. */
  variant?: MobileNavVariant
  /** What the floating pill is made of: `liquid` glass in any theme, or the theme's own floating `surface`. */
  material?: MobileNavMaterial
  /** A round button or link after the floating pill, like search. */
  action?: MobileNavAction
}

const maxSlots = 5

const slotClassName =
  "@container/mobile-nav-item group/mobile-nav-item relative flex h-(--mobile-nav-height) min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-px rounded-control px-px py-0 text-caption data-has-icon:flex-col data-has-icon:items-center font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-current:text-foreground data-open:text-foreground"

const floatingSlotClassName =
  // oxlint-disable-next-line shadcn/no-arbitrary-values -- the current icon's heavier stroke, as in small indicators
  "text-popover-foreground/80 hover:text-popover-foreground focus-visible:ring-popover-foreground data-current:text-popover-foreground data-open:text-popover-foreground data-current:[&_svg]:stroke-[2.5]"

const labelClassName =
  "max-w-full text-center leading-none text-balance wrap-break-word @max-[4.5rem]/mobile-nav-item:text-meta @max-[4.5rem]/mobile-nav-item:leading-none"

const iconClassName =
  "relative inline-flex h-control-sm w-full max-w-14 items-center justify-center rounded-full transition-colors group-data-current/mobile-nav-item:bg-accent group-data-current/mobile-nav-item:text-accent-foreground group-data-open/mobile-nav-item:bg-accent [&_svg]:size-5 [&_svg]:shrink-0"

const floatingIconClassName = "relative inline-flex h-7 items-center justify-center [&_svg]:size-5 [&_svg]:shrink-0"

// oxlint-disable-next-line shadcn/no-arbitrary-values -- concentric: the slots' radius plus the pill's inset and border
const floatingRadiusClassName = "rounded-[calc(var(--control-radius)+3px)]"

const indicatorClassName =
  // oxlint-disable-next-line shadcn/no-arbitrary-values -- a slot's share of the pill, moved by whole slots; More takes it while it is open
  "absolute inset-y-control-inset start-control-inset w-[calc((100%-4px)/var(--mobile-nav-slots))] translate-x-[calc(100%*var(--mobile-nav-slot))] rounded-control bg-popover-foreground/10 inset-ring inset-ring-popover-foreground/10 glass-control transition-[translate,opacity] duration-panel ease-standard [--mobile-nav-slot:var(--mobile-nav-current)] group-has-data-open/mobile-nav-pill:opacity-100 group-has-data-open/mobile-nav-pill:[--mobile-nav-slot:var(--mobile-nav-more)] motion-reduce:transition-none rtl:translate-x-[calc(-100%*var(--mobile-nav-slot))]"

const noOverflow: readonly MobileNavItem[] = []
const dots = <EllipsisIcon />

// oxlint-disable-next-line shadcn/no-arbitrary-values -- keeps the links above the home indicator
const safeAreaClassName = "pb-[env(safe-area-inset-bottom)]"

function target(item: MobileNavItem, renderLink: MobileNavProps["renderLink"]) {
  const render = item.render ?? renderLink?.(item)
  return render ? { render } : { href: item.href }
}

const floatingClassName =
  // oxlint-disable-next-line shadcn/no-arbitrary-values -- as tall as the room pages keep for it; the insets clear a landscape notch, and a 320px screen gets the space for five 44px slots
  "pointer-events-none h-(--mobile-nav-offset) items-start justify-center gap-items ps-[max(var(--floating-offset),env(safe-area-inset-left))] pe-[max(var(--floating-offset),env(safe-area-inset-right))] pt-items max-[22.5rem]:px-items rtl:ps-[max(var(--floating-offset),env(safe-area-inset-right))] rtl:pe-[max(var(--floating-offset),env(safe-area-inset-left))] rtl:max-[22.5rem]:px-items"

// Spec: after the label in the DOM, so the link's name reads "Inbox, 3".
function Badge({ children }: { children: ReactNode }) {
  return (
    <span
      data-slot="mobile-nav-badge"
      className="absolute start-1/2 top-inline ms-inline inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-inset-chip text-meta leading-none text-destructive-foreground"
    >
      <span className="sr-only">, </span>
      {children}
    </span>
  )
}

// Perf: a route change re-renders only the slots whose item changed.
const Slot = memo(function Slot({
  item,
  renderLink,
  floating,
}: {
  item: MobileNavItem
  renderLink: MobileNavProps["renderLink"]
  floating: boolean
}) {
  return (
    <NavigationMenuItem className="flex min-w-0 flex-1">
      <NavigationMenuLink
        {...target(item, renderLink)}
        current={item.current}
        data-slot="mobile-nav-link"
        className={cn(slotClassName, "flex-1", floating && floatingSlotClassName)}
      >
        <span className={floating ? floatingIconClassName : iconClassName}>
          <NavigationMenuLinkIcon className={floating ? "text-current" : undefined}>{item.icon}</NavigationMenuLinkIcon>
        </span>
        <span data-slot="mobile-nav-label" className={labelClassName}>
          {item.label}
        </span>
        {item.badge !== undefined && <Badge>{item.badge}</Badge>}
      </NavigationMenuLink>
    </NavigationMenuItem>
  )
})

function GlassSurface() {
  return (
    <span
      aria-hidden="true"
      data-slot="mobile-nav-surface"
      className={cn(
        "absolute inset-0 -z-10 border border-floating-border bg-floating glass-sheen shadow-floating backdrop-floating",
        floatingRadiusClassName,
      )}
    />
  )
}

const actionClassName =
  "size-full rounded-control text-popover-foreground hover:bg-popover-foreground/10 hover:text-popover-foreground focus-visible:ring-popover-foreground focus-visible:ring-inset focus-visible:ring-offset-0 [&_svg]:size-5"

function FloatingAction({ action, renderLink }: { action: MobileNavAction; renderLink: MobileNavProps["renderLink"] }) {
  const { label, icon, href, onClick } = action
  return (
    // oxlint-disable-next-line shadcn/no-arbitrary-values -- as tall as the pill: the slots, its inset and its border
    <div className="pointer-events-auto relative isolate size-[calc(var(--mobile-nav-height)+6px)] shrink-0 border border-transparent p-control-inset">
      <GlassSurface />
      {href === undefined ? (
        <Button variant="ghost" size="icon" aria-label={label} onClick={onClick} className={actionClassName}>
          {icon}
        </Button>
      ) : (
        <ButtonLink
          variant="ghost"
          size="icon"
          aria-label={label}
          href={href}
          render={renderLink?.({ label, href, icon })}
          className={actionClassName}
        >
          {icon}
        </ButtonLink>
      )}
    </div>
  )
}

function slotsFor(items: readonly MobileNavItem[], overflow: readonly MobileNavItem[], besideMore: number) {
  if (items.length <= maxSlots && overflow.length === 0) return { shown: items, more: noOverflow }
  return { shown: items.slice(0, besideMore), more: [...items.slice(besideMore), ...overflow] }
}

// Perf: a `:root:has()` rule would make every DOM change on the page check the root again, so the pill brings the rule.
// Spec: the pill's border and inset (6px), the space above it and the one below, clear of the home indicator.
const floatingOffsetCss =
  ":root{--mobile-nav-offset:calc(var(--mobile-nav-height) + 6px + var(--gap-items) + max(var(--floating-offset), env(safe-area-inset-bottom) + var(--gap-inline)))}"

function MobileNav({
  label,
  items,
  overflow = noOverflow,
  moreLabel = "More",
  moreIcon = dots,
  renderLink,
  always = false,
  variant = "bar",
  material = "liquid",
  action,
  className,
  ...props
}: MobileNavProps) {
  const floating = variant === "floating"
  const { shown, more } = slotsFor(items, overflow, floating && !action ? maxSlots : maxSlots - 1)
  const moreCurrent = more.some((item) => item.current)
  const slots = shown.length + (more.length > 0 ? 1 : 0)
  const current = moreCurrent ? shown.length : shown.findIndex((item) => item.current)

  const list = (
    <NavigationMenuList className={cn("w-full gap-0", !floating && "px-inline")}>
      {shown.map((item) => (
        <Slot key={item.label} item={item} renderLink={renderLink} floating={floating} />
      ))}
      {more.length > 0 && (
        <NavigationMenuItem value="more" className="flex min-w-0 flex-1">
          <NavigationMenuTrigger
            data-current={moreCurrent ? "" : undefined}
            className={cn(
              slotClassName,
              "hover:bg-transparent data-open:bg-transparent data-open:text-foreground [&>svg:last-child]:hidden",
              floating && floatingSlotClassName,
            )}
          >
            <span className={floating ? floatingIconClassName : iconClassName}>{moreIcon}</span>
            <span data-slot="mobile-nav-label" className={labelClassName}>
              {moreLabel}
            </span>
          </NavigationMenuTrigger>
          <NavigationMenuContent side="top" align="end" sideOffset={8} collisionPadding={8}>
            <ul className="m-0 flex w-56 list-none flex-col gap-px p-0">
              {more.map((item) => (
                <li key={item.label}>
                  <NavigationMenuLink
                    {...target(item, renderLink)}
                    current={item.current}
                    className="pointer-coarse:min-h-(--control-height-touch) data-current:bg-accent data-current:text-accent-foreground"
                  >
                    <NavigationMenuLinkIcon className={floating ? "text-current" : undefined}>
                      {item.icon}
                    </NavigationMenuLinkIcon>
                    <span className="flex-1">{item.label}</span>
                    {item.badge !== undefined && (
                      <span className={cn("text-caption", !floating && "text-muted-foreground")}>
                        <span className="sr-only">, </span>
                        {item.badge}
                      </span>
                    )}
                  </NavigationMenuLink>
                </li>
              ))}
            </ul>
          </NavigationMenuContent>
        </NavigationMenuItem>
      )}
    </NavigationMenuList>
  )

  return (
    <NavigationMenu
      aria-label={label}
      render={<nav ref={trackMobileNav} data-slot="mobile-nav" />}
      openOnHover={false}
      data-mobile-nav={variant}
      data-material={floating ? material : undefined}
      className={cn(
        "fixed inset-x-0 bottom-0 z-sticky w-full max-w-none",
        floating ? floatingClassName : ["border-t bg-background/(--glass-opacity) backdrop-surface", safeAreaClassName],
        always ? "flex" : "hidden narrow:flex",
        className,
      )}
      {...props}
    >
      {floating ? (
        <>
          <style>{floatingOffsetCss}</style>
          {material === "liquid" && <LiquidLens />}
          <div
            data-slot="mobile-nav-pill"
            className="group/mobile-nav-pill pointer-events-auto relative isolate flex w-full max-w-md min-w-0 border border-transparent p-control-inset"
            style={cssVars({
              "--mobile-nav-slots": slots,
              "--mobile-nav-current": Math.max(0, current),
              "--mobile-nav-more": shown.length,
            })}
          >
            <GlassSurface />
            <span
              aria-hidden="true"
              data-slot="mobile-nav-indicator"
              className={cn(indicatorClassName, current === -1 && "opacity-0")}
            />
            {list}
          </div>
          {action && <FloatingAction action={action} renderLink={renderLink} />}
        </>
      ) : (
        list
      )}
    </NavigationMenu>
  )
}

export { MobileNav }
export type { MobileNavAction, MobileNavItem, MobileNavMaterial, MobileNavProps, MobileNavVariant }

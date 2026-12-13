import type { ComponentProps, CSSProperties, ReactNode } from "react"
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react"

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Link, type LinkProps } from "@/components/ui/link"
import { PageLayout } from "@/components/ui/page-layout"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { cn, cssVars } from "@/lib/utils"
import { DocsToc, useTocItems, type DocsTocItem, type DocsTocProps } from "@/components/ui/docs-toc"

type DocsLayoutProps = ComponentProps<"div"> & {
  /**
   * A Topbar, usually with a SidebarTrigger in `leading`, over the main column (or across the top with
   * `sidebarPlacement="below-topbar"`). The table of contents and anchor scrolling start below it (`--topbar-height`).
   */
  topbar?: ReactNode
  /**
   * Usually a Sidebar with `trigger={false}`, a `SidebarBrand` as its `brand`, and the same controller as the
   * topbar's SidebarTrigger. It sticks at the full height beside the topbar and scrolls on its own; on narrow screens
   * it's the Sidebar's drawer.
   */
  sidebar?: ReactNode
  /**
   * `full-height` (default): the sidebar spans the page's height at the inline start, and the topbar sits over the
   * main column. `below-topbar`: the topbar spans the width and the sidebar sticks under it (the layout before 0.2.24).
   */
  sidebarPlacement?: "full-height" | "below-topbar"
  /** Usually a DocsToc; sticky beside the content on extra-wide screens. */
  toc?: ReactNode
  /** Above the page in the main column, like a DocsBreadcrumb. It scrolls with the page. */
  header?: ReactNode
  /** The `<main>` landmark's id, a SkipLink's target. */
  mainId?: string
  /** `div` when the page already has its `<main>`, like a preview inside another page. */
  as?: "main" | "div"
}

// Spec: a custom property resolves its var() where it's declared, so these derive below the root, where a consumer's
// `--docs-top`, `--docs-height` and `--docs-sidebar-width` are set.
const columns = cssVars({
  "--docs-column-height": "calc(var(--docs-height) - var(--docs-top))",
  "--docs-scroll-margin": "calc(var(--docs-top) + var(--gap-group))",
  "--docs-toc-columns": "minmax(0, 1fr) calc(var(--spacing) * 52)",
})
const sidebarWidth = cssVars({ "--sidebar-width": "var(--docs-sidebar-width)" })

/**
 * Without a `topbar`, pass `--docs-top` in `style` for the height of anything fixed above it. `--docs-sidebar-width`
 * resizes the sidebar; `--docs-height` (the viewport by default) is the height of the box that scrolls the page.
 */
function DocsLayout({
  topbar,
  sidebar,
  sidebarPlacement = "full-height",
  toc,
  header,
  mainId = "main",
  as = "main",
  className,
  style,
  children,
  ...props
}: DocsLayoutProps) {
  const top = topbar === undefined ? "0px" : "var(--topbar-height)"
  const fullHeight = sidebarPlacement === "full-height"
  const content = (
    <div
      data-slot="docs-layout-columns"
      className={cn(
        "mx-auto w-full max-w-6xl min-w-0 flex-1 gap-section px-section pt-group pb-section narrow:px-group",
        // Perf: the table of contents comes after the page in the HTML, so a first paint before the parser reaches it
        // would give the page its width and reflow it when it arrives; its own grid track keeps the page's width.
        toc === undefined ? "flex" : "grid grid-cols-1 xl:grid-cols-(--docs-toc-columns)",
      )}
    >
      <div data-slot="docs-layout-main" className="flex min-w-0 flex-1 flex-col gap-group">
        {header !== undefined && (
          <div data-slot="docs-layout-header" className="flex min-w-0">
            {header}
          </div>
        )}
        <PageLayout
          as={as}
          id={as === "main" ? mainId : undefined}
          width="full"
          className="min-w-0 flex-1 p-0 narrow:p-0 **:scroll-mt-(--docs-scroll-margin)"
        >
          {children}
        </PageLayout>
      </div>
      {toc !== undefined && (
        <ScrollArea className="sticky! top-(--docs-top) hidden max-h-(--docs-column-height) flex-col self-start xl:flex">
          <ScrollAreaViewport
            className="h-auto min-h-0 flex-1 pt-group pb-section"
            render={(part) => <div {...part} data-slot="docs-layout-toc" />}
          >
            {toc}
          </ScrollAreaViewport>
          <ScrollAreaScrollbar data-agent-hidden="" />
        </ScrollArea>
      )}
    </div>
  )
  return (
    <div
      data-slot="docs-layout"
      className={cn("flex w-full min-w-0 flex-1 flex-col", className)}
      style={
        {
          "--docs-sidebar-width": "var(--sidebar-width)",
          "--docs-top": top,
          "--docs-height": "100dvh",
          ...style,
        } as CSSProperties
      }
      {...props}
    >
      {!fullHeight && topbar}
      <div
        data-slot="docs-layout-body"
        data-sidebar-placement={sidebarPlacement}
        className="flex min-w-0 flex-1 items-start narrow:flex-col narrow:items-stretch"
        style={columns}
      >
        {sidebar !== undefined && (
          <div
            data-slot="docs-layout-sidebar"
            style={sidebarWidth}
            className={cn(
              "sticky flex shrink-0 narrow:static narrow:h-auto",
              fullHeight ? "top-0 h-(--docs-height)" : "top-(--docs-top) h-(--docs-column-height)",
              topbar === undefined ? "narrow:px-group narrow:pt-inline" : "narrow:contents",
            )}
          >
            {sidebar}
          </div>
        )}
        {fullHeight ? (
          <div data-slot="docs-layout-column" className="flex min-w-0 flex-1 flex-col self-stretch">
            {topbar}
            {content}
          </div>
        ) : (
          content
        )}
      </div>
    </div>
  )
}

type DocsPagerLink = Omit<LinkProps, "children" | "variant" | "title"> & { href: string; title: ReactNode }

type DocsPagerLabels = { navigation: string; previous: string; next: string }

type DocsPagerProps = Omit<ComponentProps<"nav">, "children"> & {
  previous?: DocsPagerLink
  next?: DocsPagerLink
  labels?: Partial<DocsPagerLabels>
}

const pagerCard =
  "group flex min-w-0 flex-1 flex-col gap-inline rounded-surface border bg-card px-inset-item py-inset-item outline-none transition-colors duration-micro ease-standard hover:border-input-strong focus-visible:ring-2 focus-visible:ring-ring"

function Arrow({ direction }: { direction: "previous" | "next" }) {
  const Icon = direction === "previous" ? ArrowLeftIcon : ArrowRightIcon
  return <Icon className="size-3.5 rtl:-scale-x-100" />
}

function DocsPager({ previous, next, labels: overrides, className, ...props }: DocsPagerProps) {
  const labels = { navigation: "Previous and next pages", previous: "Previous", next: "Next", ...overrides }
  return (
    <nav
      data-slot="docs-pager"
      aria-label={labels.navigation}
      className={cn("flex gap-items border-t pt-group narrow:flex-col", className)}
      {...props}
    >
      {previous ? (
        <Link variant="plain" className={pagerCard} {...previous} title={undefined}>
          <span className="flex items-center gap-inline text-caption text-muted-foreground">
            <Arrow direction="previous" />
            {labels.previous}
          </span>
          <span className="truncate text-title-sm">{previous.title}</span>
        </Link>
      ) : (
        <span className="flex-1 narrow:hidden" />
      )}
      {next ? (
        <Link variant="plain" className={cn(pagerCard, "items-end text-end")} {...next} title={undefined}>
          <span className="flex items-center gap-inline text-caption text-muted-foreground">
            {labels.next}
            <Arrow direction="next" />
          </span>
          <span className="max-w-full truncate text-title-sm">{next.title}</span>
        </Link>
      ) : (
        <span className="flex-1 narrow:hidden" />
      )}
    </nav>
  )
}

type DocsBreadcrumbItem = Omit<LinkProps, "children" | "variant"> & { label: ReactNode; href?: string }

type DocsBreadcrumbProps = Omit<ComponentProps<typeof Breadcrumb>, "children"> & {
  /**
   * From the top level down; the last item is the current page. Give every other item an `href`, and `onFollow`
   * to route on the client: an item without `href` renders as plain text that can't be followed.
   */
  items: readonly DocsBreadcrumbItem[]
}

function DocsBreadcrumb({ items, ...props }: DocsBreadcrumbProps) {
  return (
    <Breadcrumb data-slot="docs-breadcrumb" {...props}>
      <BreadcrumbList className="flex-nowrap text-body-sm">
        {items.map(({ label, href, ...link }, index) => {
          const last = index === items.length - 1
          return [
            index > 0 && <BreadcrumbSeparator key={`separator-${String(href ?? index)}`} />,
            <BreadcrumbItem key={String(href ?? index)} className={cn(last ? "min-w-0" : "shrink-0")}>
              {last ? (
                <BreadcrumbPage className="truncate">{label}</BreadcrumbPage>
              ) : href === undefined ? (
                <span>{label}</span>
              ) : (
                <BreadcrumbLink href={href} {...link}>
                  {label}
                </BreadcrumbLink>
              )}
            </BreadcrumbItem>,
          ]
        })}
      </BreadcrumbList>
    </Breadcrumb>
  )
}

export { DocsBreadcrumb, DocsLayout, DocsPager }
export { DocsToc, useTocItems }
export type { DocsBreadcrumbItem, DocsBreadcrumbProps, DocsLayoutProps, DocsPagerLabels, DocsPagerLink, DocsPagerProps }
export type { DocsTocItem, DocsTocProps }

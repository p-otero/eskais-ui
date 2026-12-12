import { useRef, useSyncExternalStore, type ReactNode } from "react"

import { DocsBreadcrumb, DocsLayout, DocsPager, DocsToc, useTocItems } from "@/components/ui/docs-layout"
import {
  Sidebar,
  SidebarBrand,
  SidebarGroup,
  SidebarItem,
  SidebarTrigger,
  useSidebarState,
} from "@/components/ui/sidebar"
import type { SidebarState } from "@/components/ui/sidebar"

import { storageKeys } from "../appearance-settings"
import { SiteTopbar } from "../header"
import { Logo } from "../icons"
import { useHydrated } from "../hooks/use-hydrated"
import { useOpenSections } from "../hooks/use-open-sections"
import { useScrollIntoView } from "../hooks/use-scroll-into-view"
import { CopyForAgent } from "./copy-for-agent"
import { crumbsFor, docSections, findPage, neighbours } from "../pages"
import { followTo, hrefFor, linkTo } from "../router"

const narrowQuery = "(width <= 47.5rem)"

function subscribeToNarrow(notify: () => void) {
  if (typeof matchMedia !== "function") return () => {}
  const list = matchMedia(narrowQuery)
  list.addEventListener("change", notify)
  return () => list.removeEventListener("change", notify)
}

// Spec: unknown while prerendered and hydrating, where CSS shows the topbar's brand on narrow screens only.
function useTopbarBrand(collapsed: boolean) {
  const narrow = useSyncExternalStore(
    subscribeToNarrow,
    () => typeof matchMedia === "function" && matchMedia(narrowQuery).matches,
    () => undefined,
  )
  if (narrow === undefined) return collapsed ? "shown" : "narrow"
  return narrow || collapsed ? "shown" : "none"
}

const { href: homeHref, ...homeLink } = followTo("/")
const brandLink = { href: homeHref, link: homeLink }

// Spec: the Sidebar reads the viewport after hydration, so its prerendered form is the wide one, hidden where it will be
// a drawer.
function DocsSidebar({ route, state }: { route: string; state: SidebarState }) {
  const container = useRef<HTMLDivElement>(null)
  const hydrated = useHydrated()
  useScrollIntoView(container, `a[href="${hrefFor(route)}"]`)
  const current = docSections.find((section) => section.pages.some((page) => page.route === route))?.name
  const sections = useOpenSections("eskais-site-sections", current, docSections[0]?.name)
  return (
    <div
      ref={container}
      data-prerendered={hydrated ? undefined : ""}
      className={hydrated ? "flex h-full" : "flex h-full narrow:hidden"}
    >
      <Sidebar
        label="Documentation"
        {...state.sidebarProps}
        collapse="hide"
        trigger={false}
        narrowQuery={narrowQuery}
        brand={
          <SidebarBrand
            icon={<Logo aria-hidden />}
            tile={false}
            title="Eskais UI"
            subtitle="Documentation"
            {...brandLink}
          />
        }
        className="bg-transparent"
      >
        {docSections.map((section) => (
          <SidebarGroup
            key={section.name}
            label={section.name}
            collapsible
            open={sections.isOpen(section.name)}
            onOpenChange={(open) => sections.setOpen(section.name, open)}
          >
            {section.pages.map((page) => (
              <SidebarItem key={page.route} current={page.route === route} {...linkTo(page.route)}>
                {page.title}
              </SidebarItem>
            ))}
          </SidebarGroup>
        ))}
      </Sidebar>
    </div>
  )
}

function SiteDocsLayout({ route, children }: { route: string; children: ReactNode }) {
  const article = useRef<HTMLDivElement>(null)
  const headings = useTocItems(article, "[data-toc]")
  const crumbs = crumbsFor(route)
  const sidebar = useSidebarState({ storageKey: storageKeys.sidebar })
  const topbarBrand = useTopbarBrand(sidebar.collapsed)
  return (
    <DocsLayout
      topbar={
        <SiteTopbar
          brand={topbarBrand}
          trigger={<SidebarTrigger {...sidebar.triggerProps} narrowQuery={narrowQuery} />}
        />
      }
      sidebar={<DocsSidebar route={route} state={sidebar} />}
      header={
        crumbs.length > 0 ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-items">
            <DocsBreadcrumb
              items={crumbs.map((crumb, index) =>
                index === crumbs.length - 1 ? { label: crumb.label } : { label: crumb.label, ...followTo(crumb.route) },
              )}
            />
            {findPage(route) && <CopyForAgent route={route} />}
          </div>
        ) : undefined
      }
      toc={<DocsToc items={headings} title="On this page" />}
    >
      <div ref={article} data-docs-article="" className="flex min-w-0 flex-col gap-section">
        {children}
      </div>
    </DocsLayout>
  )
}

/** Render it inside the page's Suspense boundary, so it appears with the page instead of under its spinner. */
function SiteDocsPager({ route }: { route: string }) {
  const { previous, next } = neighbours(route)
  return (
    <DocsPager
      previous={previous && { title: previous.title, ...linkTo(previous.route) }}
      next={next && { title: next.title, ...linkTo(next.route) }}
    />
  )
}

export { SiteDocsLayout, SiteDocsPager }

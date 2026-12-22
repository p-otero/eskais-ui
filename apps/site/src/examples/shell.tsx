import { useCallback, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react"
import {
  ArchiveIcon,
  BellIcon,
  CalendarIcon,
  ChartColumnIcon,
  CommandIcon,
  FolderIcon,
  InboxIcon,
  LayoutDashboardIcon,
  SunIcon,
  UsersIcon,
} from "lucide-react"

import { AccountMenu } from "@/components/ui/account-menu"
import { Shell, type ShellRoute, type ShellRouteGroup } from "@/components/ui/shell"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { DropdownMenuGroup, DropdownMenuGroupLabel, DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { Field, FieldLabel } from "@/components/ui/field"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { SidebarBrand } from "@/components/ui/sidebar"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"

export const Mode = {
  state: "state",
  hash: "hash",
  links: "links",
} as const
export type Mode = (typeof Mode)[keyof typeof Mode]

const pages: (Omit<ShellRoute, "href"> & { path: string })[] = [
  { id: "inbox", label: "Inbox", path: "/inbox", icon: InboxIcon, group: "work", mobile: true, badge: 3 },
  { id: "today", label: "Today", path: "/today", icon: SunIcon, group: "work", mobile: true },
  { id: "projects", label: "Projects", path: "/projects", icon: FolderIcon, group: "work", mobile: true },
  { id: "calendar", label: "Calendar", path: "/calendar", icon: CalendarIcon, group: "work", mobile: true },
  { id: "reports", label: "Reports", path: "/reports", icon: ChartColumnIcon, group: "work", keywords: ["stats"] },
  { id: "team", label: "Team", path: "/team", icon: UsersIcon, group: "work", keywords: ["people"] },
  { id: "dashboard", label: "Old dashboard", path: "/legacy", icon: LayoutDashboardIcon, group: "legacy" },
  { id: "archive", label: "Archive", path: "/archive", icon: ArchiveIcon, group: "legacy" },
]

const [inbox] = pages as [(typeof pages)[number], ...typeof pages]

const groups: ShellRouteGroup[] = [
  { id: "work", label: "Workspace" },
  { id: "legacy", label: "Retiring", tone: "muted" },
]

function readQuery(search: string) {
  const query = new URLSearchParams(search)
  const router = query.get("router")
  const mode: Mode = router === Mode.links || router === Mode.hash ? router : "state"
  return { path: query.get("shell") ?? "/inbox", mode }
}

function hrefFor(mode: Mode, path: string) {
  if (mode === Mode.hash) return `#${path}`
  return `?shell=${path}&router=${mode}#shell-demo`
}

function subscribeToHash(notify: () => void) {
  addEventListener("hashchange", notify)
  return () => removeEventListener("hashchange", notify)
}

const subscribeToNothing = () => () => {}

const pane = { "--shell-height": "36rem" } as CSSProperties

export default function ShellDemo() {
  const search = useSyncExternalStore(
    subscribeToNothing,
    () => location.search,
    () => "",
  )
  const loaded = useMemo(() => readQuery(search), [search])
  const [chosenMode, setMode] = useState<Mode>()
  const [chosenPath, setStatePath] = useState<string>()
  const mode = chosenMode ?? loaded.mode
  const hash = useSyncExternalStore(
    subscribeToHash,
    () => location.hash,
    () => "",
  )
  const routes = useMemo(() => pages.map((page) => ({ ...page, href: hrefFor(mode, page.path) })), [mode])
  // A history router: `router.push(href)`; here the route lives in state.
  const onNavigate = useCallback((_href: string, route: (typeof routes)[number]) => setStatePath(route.path), [])
  const path =
    mode === Mode.state ? (chosenPath ?? loaded.path) : mode === Mode.hash ? hash.slice(1) || "/inbox" : loaded.path
  const current = pages.find((page) => page.path === path) ?? inbox

  return (
    <div className="flex w-full flex-col gap-items">
      <Field>
        <FieldLabel>Router</FieldLabel>
        <SegmentedControl value={mode} onValueChange={(next) => next && setMode(next)}>
          <SegmentedControlIndicator />
          <SegmentedControlItem value="state">State (onNavigate)</SegmentedControlItem>
          <SegmentedControlItem value="hash">Hash (#/route)</SegmentedControlItem>
          <SegmentedControlItem value="links">Plain links</SegmentedControlItem>
        </SegmentedControl>
      </Field>
      <ScrollArea id="shell-demo" className="h-144 w-full rounded-surface border bg-background">
        <ScrollAreaViewport>
          <Shell
            as="div"
            style={pane}
            routes={routes}
            groups={groups}
            currentHref={hrefFor(mode, current.path)}
            onNavigate={mode === Mode.state ? onNavigate : undefined}
            mainId="shell-demo-main"
            searchShortcut={false}
            brand={
              <SidebarBrand
                icon={<CommandIcon />}
                title="Acme"
                subtitle="Enterprise"
                label="Switch the example's workspace: Acme"
                menu={
                  <DropdownMenuGroup>
                    <DropdownMenuGroupLabel>Workspaces</DropdownMenuGroupLabel>
                    <DropdownMenuItem value="acme">Acme</DropdownMenuItem>
                    <DropdownMenuItem value="globex">Globex</DropdownMenuItem>
                  </DropdownMenuGroup>
                }
              />
            }
            sidebarFooter={
              <AccountMenu
                placement="sidebar"
                user={{ name: "Ada Lovelace", email: "ada@acme.example" }}
                labels={{ signOut: "Sign out", trigger: (name) => `Example account: ${name}` }}
                onSignOut={() => {}}
              />
            }
            searchFooter={
              <>
                <span className="inline-flex items-center gap-inline">
                  <Kbd>↑</Kbd>
                  <Kbd>↓</Kbd>
                  navigate
                </span>
                <span className="inline-flex items-center gap-inline">
                  <Kbd>Esc</Kbd>
                  close
                </span>
              </>
            }
            actions={
              <Button variant="ghost" size="icon" aria-label="Notifications (example)">
                <BellIcon />
              </Button>
            }
            labels={{
              skipToContent: "Skip to the example's content",
              sidebar: "Example app",
              mobileNav: "Example app, bottom bar",
              openSearch: "Search the example",
              searchPlaceholder: "Pages and commands",
              openNavigation: "Open the example's navigation",
              closeNavigation: "Close the example's navigation",
              collapseSidebar: "Collapse the example's sidebar",
              expandSidebar: "Expand the example's sidebar",
            }}
          >
            <PageLayout
              width="dense"
              header={
                <PageHeader
                  headingLevel={3}
                  eyebrow={mode === Mode.state ? "onNavigate" : mode === Mode.hash ? "Hash router" : "Plain links"}
                  title={current.label}
                  description={`Everything in ${current.label.toLowerCase()}, as of this morning.`}
                />
              }
            >
              <div className="flex flex-col gap-section">
                {["Design review", "Quarterly plan", "Hiring loop", "Launch checklist", "Support rota", "Budget"].map(
                  (title) => (
                    <Card key={title}>
                      <CardHeader>
                        <CardTitle headingLevel={4}>{title}</CardTitle>
                        <CardDescription>Updated 2 hours ago by Ada.</CardDescription>
                      </CardHeader>
                    </Card>
                  ),
                )}
              </div>
            </PageLayout>
          </Shell>
        </ScrollAreaViewport>
        <ScrollAreaScrollbar data-agent-hidden="" className="z-sticky" />
      </ScrollArea>
    </div>
  )
}

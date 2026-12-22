import { useCallback, useMemo, useState, useSyncExternalStore } from "react"
import {
  ArchiveIcon,
  BellIcon,
  CalendarIcon,
  ChartColumnIcon,
  CommandIcon,
  FolderIcon,
  InboxIcon,
  LayoutDashboardIcon,
  PlusIcon,
  SunIcon,
  UsersIcon,
} from "lucide-react"

import { AccountMenu } from "@/components/ui/account-menu"
import { Shell, type ShellRoute, type ShellRouteGroup } from "@/components/ui/shell"
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { DropdownMenuGroup, DropdownMenuGroupLabel, DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { DocumentWorkspace } from "@/components/ui/document-workspace"
import { Kbd } from "@/components/ui/kbd"
import { CommandGroup, CommandGroupLabel, CommandItem, CommandItemIcon } from "@/components/ui/command"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"
import { SidebarBrand } from "@/components/ui/sidebar"
import { toast, ToastStack } from "@/components/ui/toast"
import { UrlParamPlace } from "@/lib/url-param"
import { HeightMode } from "@/lib/height-mode"
import { SidebarPlacement } from "@/lib/sidebar-placement"

const pages: ShellRoute[] = [
  { id: "inbox", label: "Inbox", href: "/inbox", icon: InboxIcon, group: "work", mobile: true, badge: 3 },
  { id: "today", label: "Today", href: "/today", icon: SunIcon, group: "work", mobile: true },
  { id: "projects", label: "Projects", href: "/projects", icon: FolderIcon, group: "work", mobile: true },
  { id: "calendar", label: "Calendar", href: "/calendar", icon: CalendarIcon, group: "work", mobile: true },
  { id: "reports", label: "Reports", href: "/reports", icon: ChartColumnIcon, group: "work", keywords: ["stats"] },
  { id: "team", label: "Team", href: "/team", icon: UsersIcon, group: "work", keywords: ["people"] },
  { id: "dashboard", label: "Old dashboard", href: "/legacy", icon: LayoutDashboardIcon, group: "legacy" },
  { id: "archive", label: "Archive", href: "/archive", icon: ArchiveIcon, group: "legacy" },
]

const hashRoutes: ShellRoute[] = pages.map((page) => ({ ...page, href: `#${page.href}` }))

const groups: ShellRouteGroup[] = [
  { id: "work", label: "Workspace" },
  { id: "legacy", label: "Retiring", tone: "muted" },
]

const cards = Array.from({ length: 12 }, (_, index) => `Project ${String(index + 1)}`)

function subscribeToHash(notify: () => void) {
  addEventListener("hashchange", notify)
  return () => removeEventListener("hashchange", notify)
}

function ShellBlockDemo() {
  const params = new URLSearchParams(location.search)
  const hashMode = params.get("router") === UrlParamPlace.hash
  const fillMode = params.get("main") === HeightMode.fill
  const sidebarDensity = (["default", "compact"] as const).find((density) => density === params.get("sidebarDensity"))
  const sidebarGroupGap = params.get("groupGap") ?? undefined
  const sidebarGroupHeaderHeight = params.get("groupHeaderHeight") ?? undefined
  const placement =
    params.get("sidebarPlacement") === SidebarPlacement.belowTopbar
      ? SidebarPlacement.belowTopbar
      : SidebarPlacement.fullHeight
  const planInFooter = params.get("footer") === "plan"
  const routes = hashMode ? hashRoutes : pages

  const [statePath, setStatePath] = useState("/inbox")
  const hash = useSyncExternalStore(subscribeToHash, () => location.hash)
  const currentHref = hashMode ? hash || "#/inbox" : statePath
  const onNavigate = useCallback((href: string) => setStatePath(href), [])
  const current = useMemo(() => routes.find((route) => route.href === currentHref), [currentHref, routes])

  return (
    <>
      <Shell
        routes={routes}
        groups={groups}
        currentHref={currentHref}
        onNavigate={hashMode ? undefined : onNavigate}
        storageKey="showcase-shell"
        sidebarShortcut="mod+b"
        main={fillMode ? "fill" : "flow"}
        sidebarDensity={sidebarDensity}
        sidebarGroupGap={sidebarGroupGap}
        sidebarGroupHeaderHeight={sidebarGroupHeaderHeight}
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
        labels={{ searchPlaceholder: "Pages and commands" }}
        sidebarPlacement={placement}
        brand={
          <SidebarBrand
            icon={<CommandIcon />}
            title="Acme"
            subtitle="Enterprise"
            label="Switch workspace: Acme"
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
          <>
            {planInFooter && (
              <div data-slot="demo-plan" className="flex flex-col gap-inline rounded-surface border p-inset-surface">
                <span className="text-title-sm">Pro trial</span>
                <span className="text-body-sm text-muted-foreground">12 days left on your workspace plan</span>
                <Button size="sm">Upgrade</Button>
              </div>
            )}
            <AccountMenu
              placement="sidebar"
              user={{ name: "Ana Ruiz", email: "ana@acme.example" }}
              roleLabel="Admin"
              items={[{ value: "devices", label: "Devices" }]}
              labels={{ signOut: "Sign out" }}
              onSignOut={() => toast("Signed out")}
            />
          </>
        }
        actions={
          <Button variant="ghost" size="icon" aria-label="Notifications">
            <BellIcon />
          </Button>
        }
        commandGroups={
          <CommandGroup>
            <CommandGroupLabel>Actions</CommandGroupLabel>
            <CommandItem value="new-project">
              <CommandItemIcon>
                <PlusIcon />
              </CommandItemIcon>
              New project
            </CommandItem>
          </CommandGroup>
        }
        onCommand={(value) => toast(`Ran ${value}`)}
      >
        {fillMode ? (
          <DocumentWorkspace
            explorer={<p className="p-inset-surface text-body-sm">Notes</p>}
            document={
              <div data-testid="fill-document" className="flex flex-col gap-group p-inset-surface">
                {cards.map((title) => (
                  <p key={title}>{title}: a paragraph long enough to make the document scroll on its own.</p>
                ))}
              </div>
            }
          />
        ) : (
          <PageLayout
            width="dense"
            header={
              <PageHeader
                eyebrow="Workspace"
                title={current?.label ?? "Not found"}
                description="Everything that needs a look, newest first."
              />
            }
          >
            <div className="grid gap-section md:grid-cols-2">
              {cards.map((title) => (
                <Card key={title} data-testid={title === cards.at(-1) ? "last-card" : undefined}>
                  <CardHeader>
                    <CardTitle headingLevel={2}>{title}</CardTitle>
                    <CardDescription>Updated 2 hours ago.</CardDescription>
                  </CardHeader>
                </Card>
              ))}
            </div>
          </PageLayout>
        )}
      </Shell>
      <ToastStack />
    </>
  )
}

export { ShellBlockDemo }

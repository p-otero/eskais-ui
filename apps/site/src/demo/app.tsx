import { DataLayer, useText } from "@eskais/app-sdk/react"
import { useSettings } from "@eskais/app-sdk/settings/react"
import { startTransition, useMemo, useState, type CSSProperties } from "react"

import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavIdleTimeout } from "@/components/ui/nav-idle-timeout"
import { NavForbidden, NavScreen } from "@/components/ui/nav-screen"
import { NavShell } from "@/components/ui/nav-shell"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"

import { AgentRunner } from "./agent-runner"

import { errors } from "./errors"
import { Language, locales } from "./locale"
import { nav, router } from "./nav"
import { Role, userOf } from "./permissions"
import { shop } from "./shop"
import { countryService, customerService, orderService, productService } from "./services"
import { preferences } from "./settings"
import { DemoControls, ShellActions } from "./toolbar"
import { useAgentTools, useApprovalByPerson } from "./use-agent-tools"

const pane = { "--shell-height": "44rem" } as CSSProperties
const minute = 60_000

function SignedOut({ onSignIn }: { onSignIn: () => void }) {
  const text = useText()
  return (
    <Empty size="page">
      <EmptyHeader>
        <EmptyTitle render={(props) => <h2 {...props}>{text("demo.signedOut.title")}</h2>} />
        <EmptyDescription>{text("demo.signedOut.description")}</EmptyDescription>
      </EmptyHeader>
      <Button onClick={onSignIn}>{text("demo.signedOut.signIn")}</Button>
    </Empty>
  )
}

type ShopProps = {
  role: Role
  onRoleChange: (role: Role) => void
  language: Language
  onLanguageChange: (language: Language) => void
}

const forbiddenPage = (reason: string) => <NavForbidden reason={reason} headingLevel={2} />

function Shop({ role, onRoleChange, language, onLanguageChange }: ShopProps) {
  useApprovalByPerson()
  const text = useText()
  const { values } = useSettings(preferences)
  const [signedIn, setSignedIn] = useState(true)
  const labels = {
    sidebar: text("demo.shell.sidebar"),
    mobileNav: text("demo.shell.mobileNav"),
    openSearch: text("demo.shell.openSearch"),
    palette: text("demo.shell.palette"),
    search: text("demo.shell.search"),
    empty: text("demo.shell.empty"),
    more: text("demo.shell.more"),
    skipToContent: text("demo.shell.skipToContent"),
    openNavigation: text("demo.shell.openNavigation"),
    closeNavigation: text("demo.shell.closeNavigation"),
    collapseSidebar: text("demo.shell.collapseSidebar"),
    expandSidebar: text("demo.shell.expandSidebar"),
  }
  return (
    <div data-density={values.density} lang={language} className="flex flex-col gap-items">
      <DemoControls role={role} onRoleChange={onRoleChange} language={language} onLanguageChange={onLanguageChange} />
      <ScrollArea className="h-176 w-full rounded-surface border bg-background">
        <ScrollAreaViewport>
          <NavShell
            nav={nav}
            brand={<span className="text-title-sm">{text("demo.brand")}</span>}
            as="div"
            style={pane}
            mainId="app-sdk-demo-main"
            storageKey="eskais-demo-sidebar"
            documentTitle={false}
            labels={labels}
            actions={<ShellActions />}
          >
            {signedIn ? (
              <div className="flex flex-col gap-group p-inset-surface">
                <div className="flex min-w-0 flex-col gap-items">
                  <NavBreadcrumb nav={nav} />
                  <NavScreen nav={nav} forbidden={forbiddenPage} />
                </div>
                <NavIdleTimeout
                  after={Number(values.idleMinutes) * minute}
                  warnFor={20_000}
                  crossTab="eskais-demo"
                  onIdle={() => setSignedIn(false)}
                />
              </div>
            ) : (
              <SignedOut onSignIn={() => setSignedIn(true)} />
            )}
          </NavShell>
        </ScrollAreaViewport>
        <ScrollAreaScrollbar data-agent-hidden="" className="z-sticky" />
      </ScrollArea>
    </div>
  )
}

/**
 * The shop's back office: one `DataLayer` with the shop's rules and a person of the chosen role, the router, the
 * language, this browser's preferences and the error policy, around the shell from the nav manifest.
 */
export default function ShopDemo() {
  useAgentTools()
  const [role, setRole] = useState<Role>(Role.admin)
  const [language, setLanguage] = useState<Language>(Language.en)
  const [generation, setGeneration] = useState(0)
  const locale = locales[language]
  // Spec: the page stays as it is until the new language has its words.
  const changeLanguage = (next: Language) => {
    startTransition(() => setLanguage(next))
  }
  const user = useMemo(() => userOf(role), [role])
  const reset = () => {
    for (const service of [countryService, customerService, orderService, productService]) service.reset()
    router.navigate("/dashboard")
    setRole(Role.admin)
    setLanguage(Language.en)
    setGeneration((previous) => previous + 1)
  }
  return (
    <div className="flex flex-col gap-items">
      <AgentRunner onReset={reset} />
      <DataLayer key={generation} app={shop} user={user} router={router} locale={locale} errors={errors}>
        <Shop role={role} onRoleChange={setRole} language={language} onLanguageChange={changeLanguage} />
      </DataLayer>
    </div>
  )
}

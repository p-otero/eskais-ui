import { MoonIcon, SunIcon } from "lucide-react"
import { usePreference } from "@ui-sdk/react/preferences"
import type { ReactNode } from "react"
import { ButtonLink } from "@/components/ui/button-link"
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "@/components/ui/navigation-menu"
import { Link } from "@/components/ui/link"
import { Toggle } from "@/components/ui/toggle"
import { Topbar } from "@/components/ui/topbar"
import { cn } from "@/lib/utils"

import { appearance, DARK_SCHEME } from "./appearance"
import { categories, slug, type CategoryName } from "./content/categories"
import { GithubIcon, Logo } from "./icons"
import { useRoute } from "./hooks/use-route"
import { followTo, linkTo } from "./router"
import { SiteSearch } from "./search"
import { repositoryUrl } from "./site"

const categoryBlurbs: Record<CategoryName, string> = {
  Foundations: "Appearance, tone, buttons and the small parts.",
  Forms: "Form, fields and every input, bound by name.",
  Overlays: "Dialogs, drawers, menus, popovers, ⌘K.",
  Navigation: "Sidebar, menus, tabs, breadcrumbs.",
  Layout: "Pages, sections, cards, boards.",
  Data: "Tables, charts, lists and values.",
  "Server data": "Tables, lists and filters that page, sort and search on the server.",
  "App SDK": "Screens, forms and the app's frame from your resources.",
  Git: "Commit history and graphs, file trees, branches and repositories.",
  Feedback: "Alerts, toasts, states and progress.",
  "Agent tasks": "Threads, activity with undo, the board and proposals for AI agents.",
  Editor: "Code, Markdown editing and rendering.",
  Instruments: "Dials, faders, turntables and skies to play with.",
  Blocks: "Hero, bento, steps, footer and docs layout.",
  Accounts: "Sign-in, invitations, devices and secrets.",
  "3D": "Models, a photo-to-3D scan and a live sky.",
  Signs: "LED, neon, chalk and teletext.",
  Diff: "Text and Git diffs, unified or split.",
  Assistants: "Record a task once and repeat it, tours that follow the person, and parts for your own.",
}

function ColorSchemeToggle() {
  const dark = usePreference(appearance.colorScheme).resolved === DARK_SCHEME
  return (
    <Toggle
      size="icon"
      aria-label="Dark mode"
      pressed={dark}
      className="data-pressed:bg-transparent data-pressed:text-foreground data-pressed:hover:bg-accent data-pressed:hover:text-accent-foreground"
      onPressedChange={(pressed) => appearance.colorScheme.set(pressed ? "dark" : "light")}
    >
      <MoonIcon className="hidden dark:block" />
      <SunIcon className="dark:hidden" />
    </Toggle>
  )
}

function Brand({ className, ...props }: { className?: string; "data-prerendered-brand"?: string }) {
  return (
    <Link
      {...props}
      {...followTo("/")}
      variant="plain"
      className={cn(
        "flex shrink-0 items-center gap-inline rounded-control px-inset-item text-title-sm tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <Logo aria-hidden className="size-6" />
      <span>Eskais UI</span>
    </Link>
  )
}

function MainNav({ className }: { className?: string }) {
  const route = useRoute()
  const inDocs = route.startsWith("/docs")
  return (
    <NavigationMenu aria-label="Main" className={className}>
      <NavigationMenuList>
        <NavigationMenuItem>
          <NavigationMenuLink
            variant="top"
            current={inDocs && !route.startsWith("/docs/components") && route !== "/docs/theming"}
            {...linkTo("/docs/installation")}
          >
            Docs
          </NavigationMenuLink>
        </NavigationMenuItem>
        <NavigationMenuItem value="components">
          <NavigationMenuTrigger>Components</NavigationMenuTrigger>
          <NavigationMenuContent>
            <ul className="m-0 grid w-xl list-none grid-cols-2 p-0">
              {categories.map((category) => (
                <li key={category.name}>
                  <NavigationMenuLink {...linkTo(`/docs/components#${slug(category.name)}`)}>
                    <span className="font-medium">{category.name}</span>
                    <span className="text-body-sm text-muted-foreground">{categoryBlurbs[category.name]}</span>
                  </NavigationMenuLink>
                </li>
              ))}
            </ul>
          </NavigationMenuContent>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuLink variant="top" current={route === "/docs/theming"} {...linkTo("/docs/theming")}>
            Theming
          </NavigationMenuLink>
        </NavigationMenuItem>
      </NavigationMenuList>
    </NavigationMenu>
  )
}

function HeaderActions({ children }: { children?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-inline">
      {children}
      <SiteSearch />
      <ColorSchemeToggle />
      <ButtonLink variant="ghost" size="icon" href={repositoryUrl} aria-label="Eskais UI on GitHub">
        <GithubIcon />
      </ButtonLink>
    </div>
  )
}

const TopbarBrand = { shown: "shown", narrow: "narrow", none: "none" } as const
type TopbarBrand = (typeof TopbarBrand)[keyof typeof TopbarBrand]

/**
 * Docs pages pass their sidebar's `trigger`, which opens the navigation below lg; without one, a Docs link stands in.
 * Their sidebar shows the brand on wide screens: `brand="narrow"` leaves it to CSS before hydration, `"none"` drops it.
 */
function SiteTopbar({ trigger, brand = TopbarBrand.shown }: { trigger?: ReactNode; brand?: TopbarBrand }) {
  return (
    <Topbar
      className="*:data-[slot=topbar-trailing]:flex-none"
      leading={
        <>
          {trigger}
          {brand === TopbarBrand.none ? null : (
            <Brand
              className={brand === TopbarBrand.narrow ? "hidden narrow:flex" : undefined}
              data-prerendered-brand={brand === TopbarBrand.narrow ? "" : undefined}
            />
          )}
          <MainNav className="max-lg:hidden" />
        </>
      }
      trailing={
        <HeaderActions>
          {trigger === undefined && (
            <ButtonLink variant="ghost" className="lg:hidden" {...linkTo("/docs/installation")}>
              Docs
            </ButtonLink>
          )}
        </HeaderActions>
      }
    />
  )
}

export { SiteTopbar }

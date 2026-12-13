import { useState, type ReactNode } from "react"
import { CalendarIcon, CompassIcon, HeartIcon, HouseIcon, MapIcon, SearchIcon, SettingsIcon } from "lucide-react"

import { Link } from "@/components/ui/link"
import { MobileNav, type MobileNavItem } from "@/components/ui/mobile-nav"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"

const trips = [
  { title: "Fjord crossing", detail: "Four days by ferry", className: "from-info via-violet to-chart-1" },
  { title: "Salt flats", detail: "Sunrise at 6:12", className: "from-background to-muted" },
  { title: "Ember canyon", detail: "Nine miles, some shade", className: "from-warning via-destructive to-violet" },
  { title: "Night train", detail: "Couchette, two stops", className: "from-foreground to-muted-foreground" },
  { title: "Moss trail", detail: "Easy, best in April", className: "from-success via-info to-violet" },
  { title: "Paper lanterns", detail: "Harbour, after dark", className: "from-chart-2 via-warning to-destructive" },
]

const tabs = [
  { label: "Home", href: "#home", icon: <HouseIcon /> },
  { label: "Explore", href: "#explore", icon: <CompassIcon />, badge: 2 },
  { label: "Trips", href: "#trips", icon: <CalendarIcon /> },
  { label: "Saved", href: "#saved", icon: <HeartIcon /> },
]

function useTabs(): MobileNavItem[] {
  const [current, setCurrent] = useState("Home")
  return tabs.map((tab) => ({
    ...tab,
    current: tab.label === current,
    render: <Link variant="plain" href={tab.href} onNavigate={() => setCurrent(tab.label)} />,
  }))
}

function Phone({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <figure className="flex min-w-0 flex-col gap-items">
      <div className="relative h-128 w-full overflow-hidden rounded-surface border bg-background">
        <ScrollArea className="h-full">
          <ScrollAreaViewport render={<section />} aria-label={`${caption}: places to go`}>
            <ul className="flex flex-col gap-items p-items pb-(--mobile-nav-offset)">
              {trips.map((trip) => (
                <li key={trip.title} className="overflow-hidden rounded-surface border bg-card">
                  <div className={`h-40 bg-linear-135 ${trip.className}`} />
                  <div className="flex flex-col px-inset-item py-inset-item">
                    <span className="text-title-sm">{trip.title}</span>
                    <span className="text-body-sm text-muted-foreground">{trip.detail}</span>
                  </div>
                </li>
              ))}
            </ul>
          </ScrollAreaViewport>
          <ScrollAreaScrollbar data-agent-hidden="" />
        </ScrollArea>
        {children}
      </div>
      <figcaption className="text-body-sm text-muted-foreground">{caption}</figcaption>
    </figure>
  )
}

export default function MobileNavDemo() {
  const floating = useTabs()
  const bar = useTabs()
  const [searches, setSearches] = useState(0)
  return (
    <div className="grid w-full max-w-3xl grid-cols-2 gap-section narrow:grid-cols-1">
      <Phone caption={searches === 0 ? "Floating" : `Floating, searched ${String(searches)} times`}>
        <MobileNav
          label="Floating preview"
          variant="floating"
          always
          className="absolute"
          items={floating}
          action={{
            label: "Search places",
            icon: <SearchIcon />,
            onClick: () => setSearches((count) => count + 1),
          }}
        />
      </Phone>
      <Phone caption="Bar">
        <MobileNav
          label="Bar preview"
          always
          className="absolute"
          items={bar}
          overflow={[
            { label: "Map", href: "#map", icon: <MapIcon /> },
            { label: "Settings", href: "#settings", icon: <SettingsIcon /> },
          ]}
        />
      </Phone>
    </div>
  )
}

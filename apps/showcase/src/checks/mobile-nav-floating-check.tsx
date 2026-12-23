import { useState } from "react"
import {
  BotIcon,
  ChartColumnIcon,
  FolderIcon,
  HouseIcon,
  RocketIcon,
  SearchIcon,
  SettingsIcon,
  WalletIcon,
} from "lucide-react"

import { MobileNav, MobileNavMaterial, type MobileNavItem } from "@/components/ui/mobile-nav"
import { keysOf } from "@/lib/narrow"

const tabs = [
  { label: "Home", icon: <HouseIcon /> },
  { label: "Projects", icon: <FolderIcon />, badge: 4 },
  { label: "Agents", icon: <BotIcon /> },
  { label: "Usage", icon: <ChartColumnIcon /> },
  { label: "Deploys", icon: <RocketIcon /> },
]

const overflow: readonly MobileNavItem[] = [
  { label: "Billing", href: "#billing", icon: <WalletIcon /> },
  { label: "Settings", href: "#settings", icon: <SettingsIcon /> },
]

const backgrounds = {
  light: { background: "#fff", color: "#000" },
  dark: { background: "#000", color: "#fff" },
  photo: {
    background:
      "radial-gradient(40rem 30rem at 10% 20%, #ffd166, transparent), radial-gradient(30rem 40rem at 90% 60%, #06d6a0, transparent), linear-gradient(160deg, #ef476f, #26547c 60%, #0b132b)",
  },
  stripes: { background: "repeating-linear-gradient(45deg, #000 0 14px, #fff 14px 28px, #e11d48 28px 42px)" },
}

function background(params: URLSearchParams) {
  const name = params.get("bg")
  return keysOf(backgrounds).find((key) => key === name) ?? "photo"
}

function MobileNavFloatingCheck() {
  const params = new URLSearchParams(location.search)
  const [current, setCurrent] = useState("Home")
  const [searches, setSearches] = useState(0)
  const items = tabs.slice(0, Number(params.get("items") ?? 5)).map((tab) => ({
    ...tab,
    current: tab.label === current,
    render: (
      // oxlint-disable-next-line jsx-a11y/anchor-has-content, jsx-a11y/control-has-associated-label -- MobileNav fills it with the label
      <a
        href={`#${tab.label.toLowerCase()}`}
        onClick={(event) => {
          event.preventDefault()
          setCurrent(tab.label)
        }}
      />
    ),
  }))
  return (
    <div data-testid="background" style={backgrounds[background(params)]} className="flow-root">
      <main
        data-testid="page"
        className="mx-auto mb-(--mobile-nav-offset) flex max-w-xl flex-col gap-group p-group pb-0"
      >
        <h1 className="text-title">Places</h1>
        {Array.from({ length: 24 }, (_, index) => `Stop ${String(index + 1)}`).map((stop) => (
          <p key={stop} className="text-body">
            {`${stop}: a line of the page that scrolls under the pill and stays legible around it.`}
          </p>
        ))}
        <p data-testid="last-line" className="text-body">
          {`The last line clears the pill. Searches: ${String(searches)}`}
        </p>
      </main>
      <MobileNav
        label="Primary"
        variant="floating"
        always
        material={
          params.get("material") === MobileNavMaterial.surface ? MobileNavMaterial.surface : MobileNavMaterial.liquid
        }
        items={items}
        overflow={params.has("overflow") ? overflow : undefined}
        action={
          params.has("action")
            ? { label: "Search", icon: <SearchIcon />, onClick: () => setSearches((count) => count + 1) }
            : undefined
        }
      />
    </div>
  )
}

export { MobileNavFloatingCheck }

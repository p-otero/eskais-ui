import { useText } from "@eskais/app-sdk/react"
import { joinPath } from "@eskais/app-sdk"
import { LiveStatus } from "@eskais/app-sdk/live"
import { useLive } from "@eskais/app-sdk/live/react"
import { ShoppingCartIcon } from "lucide-react"
import { useSyncExternalStore } from "react"

import { Button } from "@/components/ui/button"
import { NavJobs } from "@/components/ui/nav-jobs"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { Select } from "@/components/ui/select"
import { StatusPill } from "@/components/ui/status-pill"
import { Tone } from "@/lib/tone"

import { jobs } from "./jobs"
import { checkout, ordersLive } from "./live"
import { Language } from "./locale"
import { router } from "./nav"
import { roles, type Role } from "./permissions"

function LiveOrders() {
  const text = useText()
  const live = useLive(ordersLive)
  const tone =
    live.status === LiveStatus.live ? Tone.success : live.status === LiveStatus.error ? Tone.warning : Tone.neutral
  return (
    <div className="flex items-center gap-inline">
      <StatusPill dot tone={tone} title={live.errorText}>
        {live.status === LiveStatus.live
          ? text("demo.live.on")
          : live.status === LiveStatus.error
            ? text("demo.live.reconnecting")
            : text("demo.live.connecting")}
      </StatusPill>
      <Button variant="ghost" size="icon" aria-label={text("demo.toolbar.checkout")} onClick={() => void checkout()}>
        <ShoppingCartIcon />
      </Button>
    </div>
  )
}

/** The shell's own actions: whether orders arrive live, and the background jobs. */
export function ShellActions() {
  return (
    <div className="flex items-center gap-items">
      <LiveOrders />
      <NavJobs jobs={jobs} />
    </div>
  )
}

type DemoControlsProps = {
  role: Role
  onRoleChange: (role: Role) => void
  language: Language
  onLanguageChange: (language: Language) => void
}

/**
 * What a real app gets from the browser and the sign-in: the address the memory router is at, the role to try the
 * permissions with, and the language.
 */
export function DemoControls({ role, onRoleChange, language, onLanguageChange }: DemoControlsProps) {
  const text = useText()
  const location = useSyncExternalStore(router.subscribe, router.location, router.location)
  return (
    <div className="flex flex-wrap items-center gap-items">
      <p className="flex min-w-0 flex-1 basis-60 items-center gap-inline rounded-control border bg-muted px-control-x h-control-sm text-body-sm">
        <span className="shrink-0 text-muted-foreground">{text("demo.address")}</span>
        <output className="truncate font-mono" aria-label={text("demo.address")}>
          {joinPath(location)}
        </output>
      </p>
      <Select<Role>
        aria-label={text("demo.toolbar.role")}
        size="sm"
        triggerProps={{ className: "w-44" }}
        value={role}
        options={roles.map((entry) => ({ value: entry, label: text(`demo.roles.${entry}`) }))}
        onValueChange={(next) => {
          if (next !== null) onRoleChange(next)
        }}
      />
      <SegmentedControl<Language>
        aria-label={text("demo.toolbar.language")}
        value={language}
        onValueChange={(next) => {
          if (next) onLanguageChange(next)
        }}
      >
        <SegmentedControlIndicator />
        <SegmentedControlItem value={Language.en} lang={Language.en} aria-label="English">
          EN
        </SegmentedControlItem>
        <SegmentedControlItem value={Language.es} lang={Language.es} aria-label="Español">
          ES
        </SegmentedControlItem>
      </SegmentedControl>
    </div>
  )
}

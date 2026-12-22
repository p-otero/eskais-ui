import { useText } from "@eskais/app-sdk/react"

import { Meter, MeterLabel, MeterTrack, MeterValue } from "@/components/ui/meter"

import { useQuota, type Usage } from "./billing/use-quota"

function QuotaMeter({ label, usage }: { label: string; usage: Usage }) {
  return (
    <Meter
      value={usage.used}
      max={usage.limit}
      format={(used) => `${String(used)} of ${String(usage.limit)}`}
      tone={usage.left === 0 ? "warning" : undefined}
    >
      <MeterLabel>{label}</MeterLabel>
      <MeterValue />
      <MeterTrack />
    </Meter>
  )
}

export function UsageScreen() {
  const t = useText()
  const quota = useQuota()
  return (
    <section className="flex flex-col gap-group" aria-label={t("nav.usage")}>
      <h1 className="text-display-sm">{t("nav.usage")}</h1>
      {quota && (
        <div className="flex max-w-md flex-col gap-group">
          <QuotaMeter label={t("usage.seats")} usage={quota.seats} />
          <QuotaMeter label={t("usage.projects")} usage={quota.projects} />
        </div>
      )}
    </section>
  )
}

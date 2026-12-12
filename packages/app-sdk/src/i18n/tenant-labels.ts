import type { DataLabels } from "../core/data-labels.ts"
import type { MessageValues } from "./format.ts"

export function tenantLabelsOf(t: (key: string, values?: MessageValues) => string): DataLabels["tenant"] {
  return {
    label: t("tenant.label"),
    current: (name) => t("tenant.current", { name }),
    create: t("tenant.create"),
    loading: t("tenant.loading"),
    unknown: (name) => t("tenant.unknown", { name }),
    cantSwitch: (name) => t("tenant.cantSwitch", { name }),
    cantCreate: t("tenant.cantCreate"),
    noCreate: t("tenant.noCreate"),
    none: t("tenant.none"),
    failed: t("tenant.failed"),
  }
}

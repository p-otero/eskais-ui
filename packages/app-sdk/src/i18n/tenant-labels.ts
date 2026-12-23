import { defineLabels, type LabelsOf } from "./define-labels.ts"
import { tenantEn } from "./catalog-en-tenant.ts"
import type { TenantLabels } from "../core/data-labels.ts"

/** `TenantLabels` in a locale; `useLabels(tenantLabelsOf)` reads it in the layer's. */
export const tenantLabelsOf: LabelsOf<TenantLabels> = /* @__PURE__ */ defineLabels({ tenant: tenantEn }, ({ t }) => ({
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
}))

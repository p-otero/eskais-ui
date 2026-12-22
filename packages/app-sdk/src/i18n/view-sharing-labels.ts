import { defineLabels, type LabelsOf } from "./define-labels.ts"
import { viewSharingEn } from "./catalog-en-views.ts"
import type { ViewSharingLabels } from "../core/data-labels.ts"

/** `ViewSharingLabels` in a locale; `useLabels(viewSharingLabelsOf)` reads it in the layer's. */
export const viewSharingLabelsOf: LabelsOf<ViewSharingLabels> = /* @__PURE__ */ defineLabels(
  { viewSharing: viewSharingEn },
  ({ t }) => ({
    share: t("viewSharing.share"),
    shareView: (label) => t("viewSharing.shareView", { label }),
    audience: t("viewSharing.audience"),
    onlyYou: t("viewSharing.onlyYou"),
    everyone: t("viewSharing.everyone"),
    role: (name) => t("viewSharing.role", { name }),
    team: (name) => t("viewSharing.team", { name }),
    shared: t("viewSharing.shared"),
    sharedWith: (names) => t("viewSharing.sharedWith", { names }),
    notOwner: (label) => t("viewSharing.notOwner", { label }),
    cantShare: t("viewSharing.cantShare"),
    cantShareWith: (name) => t("viewSharing.cantShareWith", { name }),
    signedOut: t("viewSharing.signedOut"),
    noView: (id) => t("viewSharing.noView", { id }),
    localOnly: t("viewSharing.localOnly"),
  }),
)

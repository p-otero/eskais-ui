import type { ViewLabels } from "../core/data-labels.ts"
import { viewsEn } from "./catalog-en-views.ts"
import { defineLabels, type LabelsOf } from "./define-labels.ts"

/** What a list's saved views say; `useLabels(viewLabelsOf)` reads it in the layer's language. */
export const viewLabelsOf: LabelsOf<ViewLabels> = /* @__PURE__ */ defineLabels(viewsEn, ({ t, other }) => ({
  views: (name) => t("views", other(name)),
  allRows: t("allRows"),
  standardView: t("standardView"),
  saveView: t("saveView"),
  viewName: t("viewName"),
  removeView: (label) => t("removeView", { label }),
  removeViews: (name) => t("removeViews", other(name)),
  confirmRemoveView: (label) => t("confirmRemoveView", { label }),
  viewOptions: (label) => t("viewOptions", { label }),
  viewModified: t("viewModified"),
  saveViewChanges: t("saveViewChanges"),
  renameView: t("renameView"),
  defaultView: t("defaultView"),
  setDefaultView: t("setDefaultView"),
  unsetDefaultView: t("unsetDefaultView"),
  onlyThisBrowser: t("onlyThisBrowser"),
}))

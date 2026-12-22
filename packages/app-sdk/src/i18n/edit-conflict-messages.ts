import { ConflictChoice } from "../concurrency/concurrency.ts"
import type { EditConflictLabels } from "../core/data-labels.ts"
import { editConflictEn } from "./catalog-en-features.ts"
import { defineLabels, type LabelsOf } from "./define-labels.ts"

/** `EditConflictLabels` in a locale; `useLabels(editConflictLabelsOf)` reads it in the layer's. */
export const editConflictLabelsOf: LabelsOf<EditConflictLabels> = /* @__PURE__ */ defineLabels(
  { editConflict: editConflictEn },
  ({ t, gender, one }) => ({
    title: (title) => t("editConflict.title", { title, gender }),
    description: t("editConflict.description"),
    field: t("editConflict.field"),
    yours: t("editConflict.yours"),
    theirs: t("editConflict.theirs"),
    original: t("editConflict.original"),
    keepMine: t("editConflict.keepMine"),
    takeTheirs: t("editConflict.takeTheirs"),
    merge: t("editConflict.merge"),
    choice: (field) => t("editConflict.choice", { field }),
    changed: (name) => t("editConflict.changed", one(name)),
    changedDescription: t("editConflict.changedDescription"),
    reload: t("editConflict.reload"),
    saveAnyway: t("editConflict.saveAnyway"),
    noRecord: t("editConflict.noRecord"),
    noConflict: t("editConflict.noConflict"),
    saving: t("editConflict.saving"),
    noField: (field) => t("editConflict.noField", { field }),
    noSide: (side) => t("editConflict.noSide", { side, mine: ConflictChoice.mine, theirs: ConflictChoice.theirs }),
  }),
)

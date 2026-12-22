import { defineLabels, type LabelsOf } from "./define-labels.ts"
import { paletteEn } from "./catalog-en-palette.ts"
import type { PaletteLabels } from "../core/palette-labels.ts"
import type { MessageValues } from "./format.ts"

/** `PaletteLabels` in a locale; `useLabels(paletteLabelsOf)` reads it in the layer's. */
export const paletteLabelsOf: LabelsOf<PaletteLabels> = /* @__PURE__ */ defineLabels(
  { palette: paletteEn },
  ({ t }) => {
    const p = (key: string, values?: MessageValues) => t(`palette.${key}`, values)
    return {
      title: p("title"),
      placeholder: p("placeholder"),
      commands: p("commands"),
      searching: p("searching"),
      noResults: (text) => p("noResults", { text }),
      searchFailed: p("searchFailed"),
      tool: p("tool"),
      confirmTool: p("confirmTool"),
      needsApproval: (tool) => p("needsApproval", { tool }),
      needsNoApproval: (tool) => p("needsNoApproval", { tool }),
    }
  },
)

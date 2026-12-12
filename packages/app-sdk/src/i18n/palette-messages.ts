import type { PaletteLabels } from "../core/palette-labels.ts"
import type { MessageValues } from "./format.ts"

export function paletteLabelsOf(t: (key: string, values?: MessageValues) => string): PaletteLabels {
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
}

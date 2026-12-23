import { defineLabels, type LabelsOf } from "./define-labels.ts"
import { linesEn } from "./catalog-en-lines.ts"
import type { LinesLabels } from "../core/lines-labels.ts"
import type { MessageValues } from "./format.ts"

/** `LinesLabels` in a locale; `useLabels(linesLabelsOf)` reads it in the layer's. */
export const linesLabelsOf: LabelsOf<LinesLabels> = /* @__PURE__ */ defineLabels({ lines: linesEn }, ({ t }) => {
  const l = (key: string, values?: MessageValues) => t(`lines.${key}`, values)
  return {
    line: (line) => l("line", { line }),
    add: l("add"),
    remove: (line) => l("remove", { line }),
    moveUp: (line) => l("moveUp", { line }),
    moveDown: (line) => l("moveDown", { line }),
    total: l("total"),
    empty: l("empty"),
    moved: (line, to) => l("moved", { line, to }),
    readOnly: l("readOnly"),
    noLine: (line) => l("noLine", { line }),
    first: (line) => l("first", { line }),
    last: (line) => l("last", { line }),
  }
})

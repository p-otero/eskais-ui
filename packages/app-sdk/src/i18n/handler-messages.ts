import type { DataLabels } from "../core/data-labels.ts"
import type { MessageValues } from "./format.ts"

export function handlerLabelsOf(t: (key: string, values?: MessageValues) => string): DataLabels["handler"] {
  const h = (key: string, values?: MessageValues) => t(`handler.${key}`, values)
  return {
    noPath: h("noPath"),
    noRecord: h("noRecord"),
    signedOut: h("signedOut"),
    notAllowed: h("notAllowed"),
    notJson: h("notJson"),
    idChanged: h("idChanged"),
    keyChanged: (key) => h("keyChanged", { key }),
    notAFilter: (key) => h("notAFilter", { key }),
    changed: h("changed"),
    updateNeedsId: h("updateNeedsId"),
    createOnCollection: h("createOnCollection"),
    removeById: h("removeById"),
    noExport: h("noExport"),
    failed: h("failed"),
  }
}

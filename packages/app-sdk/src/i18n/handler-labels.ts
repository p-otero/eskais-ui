import type { DataLabels } from "../core/data-labels.ts"
import type { MessageValues } from "./format.ts"

export function handlerLabelsOf(t: (key: string, values?: MessageValues) => string): DataLabels["handler"] {
  return {
    noPath: t("handler.noPath"),
    noRecord: t("handler.noRecord"),
    signedOut: t("handler.signedOut"),
    notAllowed: t("handler.notAllowed"),
    notJson: t("handler.notJson"),
    idChanged: t("handler.idChanged"),
    keyChanged: (key) => t("handler.keyChanged", { key }),
    notAFilter: (key) => t("handler.notAFilter", { key }),
    notASort: (key) => t("handler.notASort", { key }),
    taken: t("handler.taken"),
    changed: t("handler.changed"),
    updateNeedsId: t("handler.updateNeedsId"),
    createOnCollection: t("handler.createOnCollection"),
    removeById: t("handler.removeById"),
    failed: t("handler.failed"),
  }
}

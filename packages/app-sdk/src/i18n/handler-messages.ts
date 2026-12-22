import { defineLabels, type LabelsOf } from "./define-labels.ts"
import { handlerEn } from "./catalog-en-refusals.ts"
import type { HandlerLabels } from "../core/data-labels.ts"
import type { MessageValues } from "./format.ts"

/** `HandlerLabels` in a locale; `useLabels(handlerLabelsOf)` reads it in the layer's. */
export const handlerLabelsOf: LabelsOf<HandlerLabels> = /* @__PURE__ */ defineLabels(
  { handler: handlerEn },
  ({ t }) => {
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
      failed: h("failed"),
    }
  },
)

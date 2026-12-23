import type { UploadLabels } from "../core/data-labels.ts"
import { uploadEn } from "./catalog-en-features.ts"
import { defineLabels, type LabelsOf } from "./define-labels.ts"
import type { MessageValues } from "./format.ts"

/** `UploadLabels` in a locale; `useLabels(uploadLabelsOf)` reads it in the layer's. */
export const uploadLabelsOf: LabelsOf<UploadLabels> = /* @__PURE__ */ defineLabels({ upload: uploadEn }, ({ t }) => {
  const u = (key: string, values?: MessageValues) => t(`upload.${key}`, values)
  return {
    tool: (label) => u("tool", { label }),
    waiting: u("waiting"),
    uploading: (name) => u("uploading", { name }),
    done: (name) => u("done", { name }),
    cancelled: u("cancelled"),
    cancel: (name) => u("cancel", { name }),
    retry: (name) => u("retry", { name }),
    remove: (name) => u("remove", { name }),
    busy: u("busy"),
    issues: {
      type: (name) => u("issues.type", { name }),
      size: (name, max) => u("issues.size", { name, max }),
      count: (name, max) => u("issues.count", { name, max }),
      invalid: (name) => u("issues.invalid", { name }),
    },
  }
})

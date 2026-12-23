import type { DataLabels } from "../core/data-labels.ts"

/** Why a check refuses or waits: the sentences a disabled control shows. */
export function checkLabelsOf(
  t: (key: string) => string,
): Pick<DataLabels, "notAllowed" | "actionNotOffered" | "whoUnknown" | "whoFailed" | "checkFailed"> {
  return {
    notAllowed: t("notAllowed"),
    actionNotOffered: t("actionNotOffered"),
    whoUnknown: t("whoUnknown"),
    whoFailed: t("whoFailed"),
    checkFailed: t("checkFailed"),
  }
}

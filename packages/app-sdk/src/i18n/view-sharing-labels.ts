import type { DataLabels } from "../core/data-labels.ts"
import type { MessageValues } from "./format.ts"

export function viewSharingLabelsOf(t: (key: string, values?: MessageValues) => string): DataLabels["viewSharing"] {
  return {
    share: t("viewSharing.share"),
    shareView: (label) => t("viewSharing.shareView", { label }),
    audience: t("viewSharing.audience"),
    onlyYou: t("viewSharing.onlyYou"),
    everyone: t("viewSharing.everyone"),
    role: (name) => t("viewSharing.role", { name }),
    team: (name) => t("viewSharing.team", { name }),
    shared: t("viewSharing.shared"),
    sharedWith: (names) => t("viewSharing.sharedWith", { names }),
    notOwner: (label) => t("viewSharing.notOwner", { label }),
    cantShare: t("viewSharing.cantShare"),
    cantShareWith: (name) => t("viewSharing.cantShareWith", { name }),
    signedOut: t("viewSharing.signedOut"),
    noView: (id) => t("viewSharing.noView", { id }),
    localOnly: t("viewSharing.localOnly"),
  }
}

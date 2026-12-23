import type { LanguageLabels, SessionLabels } from "../core/data-labels.ts"
import { sessionEn } from "./catalog-en-features.ts"
import { languageEn } from "./catalog-en-parts.ts"
import { defineLabels, type LabelsOf } from "./define-labels.ts"

/** `SessionLabels` in a locale; `useLabels(sessionLabelsOf)` reads it in the layer's. */
export const sessionLabelsOf: LabelsOf<SessionLabels> = /* @__PURE__ */ defineLabels(
  { session: sessionEn },
  ({ t }) => ({
    idleTitle: t("session.idleTitle"),
    idleCountdown: (time) => t("session.idleCountdown", { time }),
    staySignedIn: t("session.staySignedIn"),
    signOut: t("session.signOut"),
    signIn: t("session.signIn"),
    email: t("session.email"),
    password: t("session.password"),
    emailRequired: t("session.emailRequired"),
    passwordRequired: t("session.passwordRequired"),
    unknownAccount: t("session.unknownAccount"),
    wrongCredentials: t("session.wrongCredentials"),
  }),
)

/** `LanguageLabels` in a locale; `useLabels(languageLabelsOf)` reads it in the layer's. */
export const languageLabelsOf: LabelsOf<LanguageLabels> = /* @__PURE__ */ defineLabels(
  { language: languageEn },
  ({ t }) => ({
    label: t("language.label"),
    unsupported: (language) => t("language.unsupported", { code: language }),
    onServer: t("language.onServer"),
  }),
)

import { isEditConflictError } from "../concurrency/concurrency.ts"
import { classifyError } from "../errors/plain-error.ts"
import { appearanceScreenEn } from "../i18n/catalog-en-appearance.ts"
import { editConflictEn } from "../i18n/catalog-en-features.ts"
import { ownText } from "../i18n/current-locale.ts"
import { issueText } from "../resource/form-schema.ts"
import type { SettingsKit } from "./settings-kit-types.ts"

const english = { appearanceScreen: appearanceScreenEn, editConflict: editConflictEn }

export const settingsKit: SettingsKit = {
  text: (key, values) => ownText(english, key, values),
  issues: issueText,
  classify: (error) => classifyError(error, undefined),
  isEditConflict: (error) => isEditConflictError(error, true),
  ready: () => settingsKit,
}

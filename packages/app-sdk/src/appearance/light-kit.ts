import { isNumber, isRecord, isString } from "../core/guards.ts"
import { appearanceScreenEn } from "../i18n/catalog-en-appearance.ts"
import type { MessageValues } from "../i18n/define-locale.ts"
import { issuePath } from "../resource/schema.ts"
import type { SettingsKit } from "../settings/settings-kit-types.ts"

let full: SettingsKit | undefined
let loading: Promise<SettingsKit> | undefined

function load(): Promise<SettingsKit> {
  loading ??= import("../settings/settings-kit.ts").then(({ settingsKit }) => {
    full = settingsKit
    return settingsKit
  })
  return loading
}

function englishAppearanceText(key: string, values: MessageValues = {}): string {
  let node: unknown = { appearanceScreen: appearanceScreenEn }
  for (const part of key.split(".")) node = isRecord(node) ? node[part] : undefined
  if (!isString(node)) return key
  return node.replaceAll(/\{(\w+)\}/gu, (whole, name: string) => {
    const value = values[name]
    return isString(value) || isNumber(value) ? String(value) : whole
  })
}

/**
 * Words and classifies like the package's catalog and error policy once they're loaded, which the first text asked
 * for starts. Until then a value outside the lists is worded in English from the appearance screen's own words.
 */
export const lightKit: SettingsKit = {
  text(key, values) {
    if (full) return full.text(key, values)
    void load()
    return englishAppearanceText(key, values)
  },
  issues(issues) {
    if (full) return full.issues(issues)
    void load()
    return issues
      .map((issue) => (issuePath(issue) === "" ? issue.message : `${issuePath(issue)}: ${issue.message}`))
      .join("; ")
  },
  classify: (error) => (full ? full.classify(error) : load().then((kit) => kit.classify(error))),
  isEditConflict: (error) => full?.isEditConflict(error) ?? false,
  ready: () => full ?? load(),
}

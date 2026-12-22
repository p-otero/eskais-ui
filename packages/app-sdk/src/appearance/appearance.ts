import { settingsKit } from "../settings/settings-kit.ts"
import {
  AppearancePalette,
  AppearanceTheme,
  createAppearanceSettings,
  type AppearanceOptions,
  type AppearanceSettings,
} from "./appearance-core.ts"

export {
  AppearanceChoice,
  AppearanceColorScheme,
  AppearanceDensity,
  AppearanceField,
  AppearancePalette,
  AppearanceRadius,
  AppearanceTheme,
  type AppearanceAttributes,
  type AppearanceChoiceLists,
  type AppearanceChoices,
  type AppearanceLevels,
  type AppearanceOptions,
  type AppearanceOrganizationOptions,
  type AppearanceSettings,
  type AppearanceTarget,
  type AppearanceValues,
} from "./appearance-core.ts"

/**
 * An app's look as App SDK settings: the colour scheme, theme, palette, density and radius, checked against the lists
 * the app ships and kept in its storage. With `organization`, the organisation's look sets the defaults and only a
 * person its `can` allows changes it, and each field a person leaves `AppearanceChoice.inherit` follows it.
 * `attach({ target: createAppearance(…) })` puts the look on `<html>`; `attributes` renders it from the server.
 */
export function defineAppearance<
  const Theme extends string = AppearanceTheme,
  const Palette extends string = AppearancePalette,
>(options: AppearanceOptions<Theme, Palette> = {}): AppearanceSettings<Theme, Palette> {
  return createAppearanceSettings(options, settingsKit)
}

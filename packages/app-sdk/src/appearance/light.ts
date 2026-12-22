import { lightKit } from "./light-kit.ts"
import {
  AppearancePalette,
  AppearanceTheme,
  createAppearanceSettings,
  type AppearanceOptions,
  type AppearanceSettings,
} from "./appearance-core.ts"

export {
  AppearanceColorScheme,
  AppearanceDensity,
  AppearancePalette,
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
 * An app's look as App SDK settings: colour scheme, theme, palette, density and radius, checked against the app's lists
 * and kept in its storage; with `organization`, the organisation's look is the default a person's `inherit` follows.
 * The package's catalog loads the first time a text is asked for; a refusal worded before it arrives is in English.
 */
export function defineAppearance<
  const Theme extends string = AppearanceTheme,
  const Palette extends string = AppearancePalette,
>(options: AppearanceOptions<Theme, Palette> = {}): AppearanceSettings<Theme, Palette> {
  return createAppearanceSettings(options, lightKit)
}

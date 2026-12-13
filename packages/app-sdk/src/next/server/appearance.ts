import { cookies } from "next/headers"

import type { AppearanceAttributes, AppearanceSettings, AppearanceValues } from "../../appearance/appearance.ts"
import { isCookiePreferences } from "../../preferences/cookie.ts"

export type ReadAppearanceOptions = {
  /** The organisation's look when the server reads it from elsewhere than cookies, such as the backend. */
  organization?: unknown
}

export type RequestAppearance<Theme extends string, Palette extends string> = {
  /** The look in effect for this request. */
  values: AppearanceValues<Theme, Palette>
  /** Spread on `<html>`, so the first paint has the look. */
  attributes: AppearanceAttributes
  /** For `SettingsHydration`, so the browser's first render matches: the levels read here, by settings id. */
  settings: Record<string, unknown>
}

/**
 * The request's look, from the cookies of the levels kept in `cookiePreferences` (and `organization` when the server
 * read it elsewhere): the attributes for `<html>` and the values for `SettingsHydration`.
 */
export async function readAppearance<Theme extends string, Palette extends string>(
  appearance: AppearanceSettings<Theme, Palette>,
  options: ReadAppearanceOptions = {},
): Promise<RequestAppearance<Theme, Palette>> {
  const jar = await cookies()
  const settings: Record<string, unknown> = {}
  const { user, organization } = appearance
  if (user && isCookiePreferences(user.storage)) settings[user.id] = user.fromCookies(jar)
  if (organization && options.organization !== undefined)
    settings[organization.id] = organization.read(options.organization)
  else if (organization && isCookiePreferences(organization.storage))
    settings[organization.id] = organization.fromCookies(jar)
  const values = appearance.resolve({
    user: user ? settings[user.id] : undefined,
    organization: organization ? settings[organization.id] : undefined,
  })
  return { values, attributes: appearance.attributes(values), settings }
}

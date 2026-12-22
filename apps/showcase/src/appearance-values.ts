import type { ColorSchemeValue } from "@ui-sdk/core"

import type { Density, Radius } from "@/components/ui/appearance"

/** The density and radius that leave their attribute off `<html>`. */
export const LEFT_OFF = "default" satisfies Density & Radius
/** The theme the glass controls tune. */
export const GLASS_THEME = "glass"
/** The resolved colour scheme the dark toggle reads. */
export const DARK_SCHEME = "dark" satisfies ColorSchemeValue

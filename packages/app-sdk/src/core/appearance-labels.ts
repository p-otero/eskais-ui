/** What the appearance settings say; a theme or palette of your own is worded by `settings.<id>.values.<field>`. */
export type AppearanceScreenLabels = {
  title: string
  personal: string
  organization: string
  organizationDescription: string
  fields: { colorScheme: string; theme: string; palette: string; density: string; radius: string }
  /** A field that follows the organisation's look, with what that is now: "Organisation default (Dark)". */
  inherit: (value: string) => string
  discard: string
  /** A value that isn't one of the field's choices. */
  notOneOf: (value: string, choices: string) => string
  values: {
    colorScheme: Readonly<Record<string, string>>
    theme: Readonly<Record<string, string>>
    palette: Readonly<Record<string, string>>
    density: Readonly<Record<string, string>>
    radius: Readonly<Record<string, string>>
  }
}

export const appearanceLabelsEn: AppearanceScreenLabels = {
  title: "Appearance",
  personal: "Your appearance",
  organization: "Organisation appearance",
  organizationDescription: "The look everyone in the organisation starts with. Each person can change theirs.",
  fields: { colorScheme: "Colour scheme", theme: "Theme", palette: "Palette", density: "Density", radius: "Corners" },
  inherit: (value) => `Organisation default (${value})`,
  discard: "Discard changes",
  notOneOf: (value, choices) => `“${value}” isn't one of ${choices}.`,
  values: {
    colorScheme: { system: "System", light: "Light", dark: "Dark" },
    theme: { default: "Default", compact: "Compact", glass: "Glass", liquid: "Liquid glass" },
    palette: {
      default: "Default",
      neutral: "Neutral",
      blue: "Blue",
      violet: "Violet",
      green: "Green",
      orange: "Orange",
    },
    density: { default: "Default", compact: "Compact" },
    radius: { default: "Default", none: "Square", sm: "Small", md: "Medium", lg: "Large", full: "Round" },
  },
}

export const appearanceLabelsEs: AppearanceScreenLabels = {
  title: "Apariencia",
  personal: "Tu apariencia",
  organization: "Apariencia de la organización",
  organizationDescription: "El aspecto con el que empieza toda la organización. Cada persona puede cambiar el suyo.",
  fields: {
    colorScheme: "Esquema de color",
    theme: "Tema",
    palette: "Paleta",
    density: "Densidad",
    radius: "Esquinas",
  },
  inherit: (value) => `Predeterminado de la organización (${value})`,
  discard: "Descartar cambios",
  notOneOf: (value, choices) => `«${value}» no es una de las opciones: ${choices}.`,
  values: {
    colorScheme: { system: "Sistema", light: "Claro", dark: "Oscuro" },
    theme: { default: "Predeterminado", compact: "Compacto", glass: "Cristal", liquid: "Cristal líquido" },
    palette: {
      default: "Predeterminada",
      neutral: "Neutra",
      blue: "Azul",
      violet: "Violeta",
      green: "Verde",
      orange: "Naranja",
    },
    density: { default: "Predeterminada", compact: "Compacta" },
    radius: {
      default: "Predeterminadas",
      none: "Rectas",
      sm: "Pequeñas",
      md: "Medianas",
      lg: "Grandes",
      full: "Redondas",
    },
  },
}

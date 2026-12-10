export const appearanceScreenEn = {
  title: "Appearance",
  personal: "Your appearance",
  organization: "Organisation appearance",
  organizationDescription: "The look everyone in the organisation starts with. Each person can change theirs.",
  fields: { colorScheme: "Colour scheme", theme: "Theme", palette: "Palette", density: "Density", radius: "Corners" },
  inherit: "Organisation default ({value})",
  discard: "Discard changes",
  notOneOf: "“{value}” isn't one of {choices}.",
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

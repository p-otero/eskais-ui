const themeRoles: Record<string, string> = {
  theme:
    "the tokens every component reads, on :root and .dark; a token you already define under the same name is replaced",
  "theme-compact": 'compact sizes and spacing, only under data-density="compact" or a board\'s compact density',
  "theme-glass": 'translucent surfaces, only under data-theme="glass"',
  "theme-liquid": 'liquid glass, only under data-theme="liquid" or data-material="liquid"',
  palettes: "colour presets, only under data-palette",
}

const themeRole = (name: string) => themeRoles[name] ?? "CSS rules this item needs"

/** Items every install already has, so an item page doesn't list them as dependencies. */
const alwaysInstalled = new Set(["utils", "theme"])

export { alwaysInstalled, themeRole }

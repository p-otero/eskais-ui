/** What the app's command palette and its global search say. */
export type PaletteLabels = {
  title: string
  placeholder: string
  commands: string
  searching: string
  /** "Nothing matches “acme”". */
  noResults: (text: string) => string
  searchFailed: string
  /** The palette's group for agents: `search` and `run`. */
  tool: string
  /** The group whose `run` waits for a person's approval: the destructive commands. */
  confirmTool: string
  /** Why the other group refuses a command, and where it runs: `tool` is that group's name. */
  needsApproval: (tool: string) => string
  needsNoApproval: (tool: string) => string
}

export const paletteLabelsEn: PaletteLabels = {
  title: "Search",
  placeholder: "Search pages, commands and records…",
  commands: "Commands",
  searching: "Searching…",
  noResults: (text) => `Nothing matches “${text}”`,
  searchFailed: "Some results couldn't load.",
  tool: "Command palette",
  confirmTool: "Commands that need approval",
  needsApproval: (tool) => `it needs a person's approval: run it from “${tool}”`,
  needsNoApproval: (tool) => `it needs no approval: run it from “${tool}”`,
}

export const paletteLabelsEs: PaletteLabels = {
  title: "Buscar",
  placeholder: "Busca páginas, comandos y registros…",
  commands: "Comandos",
  searching: "Buscando…",
  noResults: (text) => `Nada coincide con «${text}»`,
  searchFailed: "Algunos resultados no se pudieron cargar.",
  tool: "Paleta de comandos",
  confirmTool: "Comandos que necesitan aprobación",
  needsApproval: (tool) => `necesita la aprobación de una persona: ejecútalo desde «${tool}»`,
  needsNoApproval: (tool) => `no necesita aprobación: ejecútalo desde «${tool}»`,
}

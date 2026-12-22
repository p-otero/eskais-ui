const docTerms = [
  {
    word: "Registry item",
    meaning:
      "What one shadcn add installs: a component, a block, a module of shared code or a theme, as source files in your project.",
    guide: "/docs/components",
    link: "Every component",
  },
  {
    word: "UI SDK part",
    meaning:
      "A control from Vercel UI SDK, such as a button, a menu item or a tab, that gives agents its role, name and actions. Every control here is one.",
    guide: "/docs/agents",
    link: "Agents",
  },
  {
    word: "Agent-native",
    meaning:
      "An agent reads the page and operates its parts by name through the agent bridge, and an action you mark destructive waits for a person.",
    guide: "/docs/agents",
    link: "Agents",
  },
  {
    word: "Tone",
    meaning:
      "The six words every status component shares: neutral, info, success, warning, destructive, and violet for a category.",
    guide: "/docs/tone",
    link: "Tone",
  },
] as const

export { docTerms }

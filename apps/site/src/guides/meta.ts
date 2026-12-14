const guideGroups = ["Get started", "Theming", "Guides", "App SDK"] as const

type GuideGroup = (typeof guideGroups)[number]

type GuideMeta = {
  slug: string
  title: string
  /** What search results and the browser tab call the page. */
  metaTitle: string
  description: string
  /** Registry items this guide documents instead of a component page. */
  covers?: string[]
  /** The docs sidebar section, before the component categories. */
  group: GuideGroup
}

const guides: GuideMeta[] = [
  {
    slug: "installation",
    group: "Get started",
    title: "Installation",
    metaTitle: "Install Eskais UI with shadcn",
    description:
      "Add the Eskais registry to components.json, set the aliases and install your first component with shadcn.",
    covers: [
      "utils",
      "font-geist",
      "font-inter",
      "lint-rules",
      "test-utils",
      "narrow",
      "duration-text",
      "number-text",
      "visual-viewport",
      "mobile-nav-height",
      "elapsed-seconds",
      "announce-change",
      "use-media-query",
      "sidebar-rail",
      "sheet-reader",
    ],
  },
  {
    slug: "theming",
    group: "Theming",
    title: "Theming",
    metaTitle: "Theming with seed tokens and palettes",
    description: "Seed tokens, palettes, the compact, glass and liquid glass themes, dark mode and the theme editor.",
    covers: ["theme", "theme-compact", "theme-glass", "theme-liquid", "palettes"],
  },
  {
    slug: "tokens",
    group: "Theming",
    title: "Spacing and tokens",
    metaTitle: "Spacing and design tokens",
    description: "Spacing roles, typography, elevation, layers, motion, touch targets and the narrow breakpoint.",
  },
  {
    slug: "tone",
    group: "Theming",
    title: "Tone and colour",
    metaTitle: "Status tones and colour",
    description:
      "One vocabulary for status: neutral, info, success, warning, destructive and violet, with soft tokens and links.",
  },
  {
    slug: "icons",
    group: "Theming",
    title: "Icons",
    metaTitle: "Icons with lucide-react",
    description:
      "lucide-react icons by name, decorative or named with Icon, sized by their control and coloured by tone.",
    covers: ["icon"],
  },
  {
    slug: "keyboard",
    group: "Guides",
    title: "Keyboard and long lists",
    metaTitle: "Keyboard navigation and long lists",
    description:
      "Shortcuts with scopes and a ? dialog, the keyboard map for lists and tables, and virtualization for thousands of rows.",
    covers: ["row-navigation", "virtual-rows", "trail-rows"],
  },
  {
    slug: "row-actions",
    group: "Guides",
    title: "Row actions",
    metaTitle: "Row actions in lists and grids",
    description:
      "Open, Copy and Start on a list row: a grid that keyboards and agents reach without selecting the row or moving a MasterDetail's detail.",
  },
  {
    slug: "performance",
    group: "Guides",
    title: "Performance",
    metaTitle: "React component performance budgets",
    description:
      "What a key press may cost, the budgets CI holds, the bun run perf harness and how to measure your own screens.",
    covers: ["three-stage"],
  },
  {
    slug: "server-data",
    group: "Guides",
    title: "Server data",
    metaTitle: "Server data for React tables and lists",
    description:
      "Tables, lists and comboboxes over any backend: pagination styles, wire formats, adapters, serializers and the URL.",
  },
  {
    slug: "app-sdk",
    group: "App SDK",
    title: "App SDK",
    metaTitle: "App SDK: React screens from your data",
    description:
      "Declare resources, actions and navigation once; get tables, forms, records, a shell and agent tools in React, over any backend.",
    covers: [
      "resource-kit",
      "resource-actions",
      "resource-conflict",
      "resource-history",
      "resource-routes",
      "resource-screen",
      "nav-command",
      "app-next-backend",
    ],
  },
  {
    slug: "app-sdk-demo",
    group: "App SDK",
    title: "Demo app",
    metaTitle: "App SDK demo: a live shop back office",
    description:
      "A shop's back office built with App SDK, running in your browser: orders, customers, products, jobs, live data, roles and two languages.",
  },
  {
    slug: "app-sdk-data",
    group: "App SDK",
    title: "Data and views",
    metaTitle: "App SDK data: resources, views and feeds",
    description:
      "Resources over any service, saved views, endless feeds, edit conflicts and optimistic updates, with examples for each.",
  },
  {
    slug: "app-sdk-actions",
    group: "App SDK",
    title: "Actions and errors",
    metaTitle: "App SDK actions, bulk actions and errors",
    description:
      "Row, bulk and global actions with confirmation and undo, error reasons, retries, idempotency keys and dialogs, by example.",
    covers: ["resource-status", "resource-approvals", "resource-audit-log"],
  },
  {
    slug: "app-sdk-permissions",
    group: "App SDK",
    title: "Permissions and navigation",
    metaTitle: "App SDK permissions, navigation and shortcuts",
    description:
      "Roles and operations in your own words, one nav manifest for sidebar, palette and breadcrumbs, and keyboard shortcuts.",
  },
  {
    slug: "app-sdk-forms",
    group: "App SDK",
    title: "Forms and flows",
    metaTitle: "App SDK forms: actions, conflicts, drafts and flows",
    description:
      "Forms bound to actions with the server's field errors, conflict alerts, read-only records, drafts that survive a reload and guarded flows.",
  },
  {
    slug: "app-sdk-files",
    group: "App SDK",
    title: "Files",
    metaTitle: "App SDK uploads, imports and Excel export",
    description:
      "Uploads with progress and retries over signed URLs or your own transport, CSV and Excel import, and workbook export.",
  },
  {
    slug: "app-sdk-async",
    group: "App SDK",
    title: "Async and live",
    metaTitle: "App SDK live data, jobs, polling and locks",
    description:
      "Push sources into the cache, background jobs with progress, polling until done, server locks, shared clocks and cooldowns.",
  },
  {
    slug: "app-sdk-session",
    group: "App SDK",
    title: "Session and app state",
    metaTitle: "App SDK sign-in, idle timeout, settings and URL state",
    description:
      "Sign in against a backend that owns the session, sign out after inactivity across tabs, typed settings and URL state.",
  },
  {
    slug: "app-sdk-i18n",
    group: "App SDK",
    title: "Languages and formatting",
    metaTitle: "App SDK languages, locales and formatting",
    description:
      "Shipped ICU catalogs in English and Spanish, strict locales for your resources, and dates, money and sizes in one time zone.",
  },
  {
    slug: "git-views",
    group: "Guides",
    title: "Git views",
    metaTitle: "Git history and diff views in React",
    description:
      "A history beside the selected commit, the working tree's staged and unstaged changes, a repository picker and a commit view.",
  },
  {
    slug: "routing",
    group: "Guides",
    title: "Routing and the URL",
    metaTitle: "Routing and URL state",
    description:
      "A router adapter for blocks that keep state in the URL: hash and history routers, your own router's API, or controlled selection.",
    covers: ["url-param"],
  },
  {
    slug: "agents",
    group: "Get started",
    title: "Agents",
    metaTitle: "UI that AI agents can operate",
    description:
      "Every control is a UI SDK part an agent can read and operate, with a person approving what can't be undone.",
    covers: ["action-refusal", "rejection-content"],
  },
  {
    slug: "accessibility",
    group: "Guides",
    title: "Accessibility",
    metaTitle: "Accessible React components",
    description:
      "Names, landmarks, focus, contrast, touch targets and reduced motion: what the components do and what you still do.",
  },
  {
    slug: "i18n",
    group: "Guides",
    title: "Internationalization",
    metaTitle: "Internationalization",
    description:
      "No default copy in a specific language: labels, form messages, dates and numbers in the reader's locale.",
    covers: ["locale"],
  },
  {
    slug: "agent-skills",
    group: "Get started",
    title: "Agent skills",
    metaTitle: "Agent skills for coding agents",
    description:
      "Install the eskais-ui, eskais-app-sdk, eskais-mockup and eskais-perf skills into .agents/skills, and point your coding agent at them.",
    covers: ["eskais-ui-skill", "eskais-app-sdk-skill", "eskais-mockup-skill", "eskais-perf-skill"],
  },
  {
    slug: "mockups",
    group: "Get started",
    title: "Mockups",
    metaTitle: "Offline HTML mockups from your components",
    description:
      "Sketch a screen in TSX with your own components and fixtures, then build one offline HTML file and validate it.",
    covers: ["eskais-mockup-cli"],
  },
]

export { guideGroups, guides }
export type { GuideGroup, GuideMeta }

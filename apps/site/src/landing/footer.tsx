import { SiteFooter } from "@/components/ui/site-footer"

import { Logo } from "../icons"
import { linkTo } from "../router"
import { repositoryUrl } from "../site"

const groups = [
  {
    title: "Docs",
    links: [
      { label: "Installation", ...linkTo("/docs/installation") },
      { label: "Theming", ...linkTo("/docs/theming") },
      { label: "Agents", ...linkTo("/docs/agents") },
      { label: "Agent skills", ...linkTo("/docs/agent-skills") },
      { label: "Mockups", ...linkTo("/docs/mockups") },
      { label: "App SDK", ...linkTo("/docs/app-sdk") },
      { label: "Accessibility", ...linkTo("/docs/accessibility") },
    ],
  },
  {
    title: "Components",
    links: [
      { label: "Form", ...linkTo("/docs/components/form") },
      { label: "AgentTaskBoard", ...linkTo("/docs/components/agent-task-board") },
      { label: "Conversation", ...linkTo("/docs/components/conversation") },
      { label: "Terminal", ...linkTo("/docs/components/terminal") },
      { label: "All components", ...linkTo("/docs/components") },
    ],
  },
  {
    title: "Project",
    links: [
      { label: "GitHub", href: repositoryUrl, external: true },
      { label: "Changelog", href: `${repositoryUrl}/blob/main/CHANGELOG.md`, external: true },
      { label: "@eskais/mockup on npm", href: "https://www.npmjs.com/package/@eskais/mockup", external: true },
      { label: "@eskais/app-sdk on npm", href: "https://www.npmjs.com/package/@eskais/app-sdk", external: true },
      { label: "UI SDK docs", href: "https://ui-sdk.dev/docs", external: true },
    ],
  },
]

function Footer() {
  return (
    <SiteFooter
      className="mt-auto bg-background/60"
      brand={
        <>
          <Logo aria-hidden className="size-6" />
          Eskais UI
        </>
      }
      description="Agent-native, accessible React components on Vercel UI SDK. Open source under the MIT license."
      groups={groups}
      bottom="Built with Eskais UI. Every control on this site is a registry component."
    />
  )
}

export { Footer }

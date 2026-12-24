import { PageLayout } from "@/components/ui/page-layout"

import { AgentView } from "./agent-view"
import { AppSdk } from "./app-sdk"
import { Assistants } from "./assistants"
import { Footer } from "./footer"
import { Gallery } from "./gallery"
import { HeavyPieces } from "./heavy-pieces"
import { SiteHero } from "./hero"
import { Mockup } from "./mockup"
import { PreviewProvider } from "./preview-scope"
import { QuickStart } from "./quick-start"
import { Recent } from "./recent"

function Landing() {
  return (
    <PreviewProvider>
      <PageLayout as="main" className="py-0 narrow:py-0">
        <SiteHero />
        <Recent />
        <AgentView />
        <Assistants />
        <HeavyPieces />
        <Gallery />
        <AppSdk />
        <Mockup />
        <QuickStart />
      </PageLayout>
      <Footer />
    </PreviewProvider>
  )
}

export { Landing }

import { PageLayout } from "@/components/ui/page-layout"

import { AgentView } from "./agent-view"
import { AppSdk } from "./app-sdk"
import { Features } from "./bento"
import { Footer } from "./footer"
import { Gallery } from "./gallery"
import { SiteHero } from "./hero"
import { Install } from "./install"
import { Mockup } from "./mockup"
import { PreviewProvider } from "./preview-scope"
import { QuickStart } from "./quick-start"
import { Recent } from "./recent"

function Landing() {
  return (
    <PreviewProvider>
      <PageLayout as="main" className="py-0 narrow:py-0">
        <SiteHero />
        <AgentView />
        <Gallery />
        <Recent />
        <Features />
        <AppSdk />
        <Mockup />
        <QuickStart />
        <Install />
      </PageLayout>
      <Footer />
    </PreviewProvider>
  )
}

export { Landing }

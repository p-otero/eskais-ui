import { PageLayout } from "@/components/ui/page-layout"

import { AppSdk } from "./app-sdk"
import { Features } from "./bento"
import { Footer } from "./footer"
import { Gallery } from "./gallery"
import { SiteHero } from "./hero"
import { Install } from "./install"
import { Pillars } from "./pillars"
import { PreviewProvider } from "./preview-scope"
import { QuickStart } from "./quick-start"
import { Recent } from "./recent"

function Landing() {
  return (
    <PreviewProvider>
      <PageLayout as="main" className="py-0 narrow:py-0">
        <SiteHero />
        <Pillars />
        <Gallery />
        <Recent />
        <Features />
        <AppSdk />
        <QuickStart />
        <Install />
      </PageLayout>
      <Footer />
    </PreviewProvider>
  )
}

export { Landing }

import { PageLayout } from "@/components/ui/page-layout"

import { HeroVariant, useHeroVariant } from "../hooks/use-hero-variant"
import { AgentView } from "./agent-view"
import { AppSdk } from "./app-sdk"
import { Features } from "./bento"
import { Footer } from "./footer"
import { Gallery } from "./gallery"
import { SiteHero } from "./hero"
import { HeroA } from "./hero-a"
import { HeroB } from "./hero-b"
import { Install } from "./install"
import { Mockup } from "./mockup"
import { Pillars } from "./pillars"
import { PreviewProvider } from "./preview-scope"
import { QuickStart } from "./quick-start"
import { Recent } from "./recent"

function Landing() {
  const variant = useHeroVariant()
  return (
    <PreviewProvider>
      <PageLayout as="main" className="py-0 narrow:py-0">
        {variant === HeroVariant.a || variant === HeroVariant.b ? (
          <>
            {variant === HeroVariant.a ? <HeroA /> : <HeroB />}
            <AgentView />
          </>
        ) : (
          <>
            <SiteHero />
            <Pillars />
          </>
        )}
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

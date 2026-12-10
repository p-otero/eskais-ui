import { PageLayout } from "@/components/ui/page-layout"

import { HeroVariant, useHeroVariant } from "../hooks/use-hero-variant"
import { AppSdk } from "./app-sdk"
import { Features } from "./bento"
import { Footer } from "./footer"
import { Gallery } from "./gallery"
import { SiteHero } from "./hero"
import { CategoriesA, FiguresA, HeroA } from "./hero-a"
import { CategoriesB, HeroB, ShelfB } from "./hero-b"
import { Install } from "./install"
import { Pillars } from "./pillars"
import { PreviewProvider } from "./preview-scope"
import { QuickStart } from "./quick-start"
import { Recent } from "./recent"

function Landing() {
  const variant = useHeroVariant()
  return (
    <PreviewProvider>
      <PageLayout as="main" className="py-0 narrow:py-0">
        {variant === HeroVariant.a ? (
          <>
            <HeroA />
            <FiguresA />
            <CategoriesA />
          </>
        ) : variant === HeroVariant.b ? (
          <>
            <HeroB />
            <ShelfB />
            <CategoriesB />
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
        <QuickStart />
        <Install />
      </PageLayout>
      <Footer />
    </PreviewProvider>
  )
}

export { Landing }

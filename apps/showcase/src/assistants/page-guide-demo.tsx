import { PageGuide } from "@/components/ui/page-guide"

import { catalogGuides } from "./catalog-guides"
import { goTo, Shop } from "./shop"

function PageGuideDemo() {
  return (
    <Shop>
      <PageGuide guides={catalogGuides} onNavigate={goTo} />
    </Shop>
  )
}

export { PageGuideDemo }

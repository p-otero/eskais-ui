import { NavAppearanceProvider } from "@/components/ui/nav-appearance"

import { appearance } from "./appearance"
import { ProjectsPage } from "./projects-page"

export function App() {
  return (
    <NavAppearanceProvider appearance={appearance}>
      <ProjectsPage />
    </NavAppearanceProvider>
  )
}

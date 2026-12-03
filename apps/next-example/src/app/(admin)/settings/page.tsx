import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"

export const metadata = { title: "Ajustes" }

export default function SettingsPage() {
  return <PageLayout header={<PageHeader title="Ajustes" description="Una ruta propia gana al catch-all." />} />
}

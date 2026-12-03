import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"

export default function NotFound() {
  return <PageLayout header={<PageHeader title="No existe" description="No hay ninguna página en esta dirección." />} />
}

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"

import { Backoffice } from "./app-sdk-backoffice"

export default function NavBreadcrumbDemo() {
  return <Backoffice path="/customers/3/edit">{(nav) => <NavBreadcrumb nav={nav} />}</Backoffice>
}

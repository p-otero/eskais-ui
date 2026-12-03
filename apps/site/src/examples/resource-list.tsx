import { ResourceList } from "@/components/ui/resource-list"

import { Backoffice, customers } from "./app-sdk-backoffice"

export default function ResourceListDemo() {
  return <Backoffice>{() => <ResourceList resource={customers} className="h-96 w-full max-w-md" />}</Backoffice>
}

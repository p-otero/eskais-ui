import { useResource } from "@eskais/app-sdk/react"

import { ResourceRecord } from "@/components/ui/resource-record"

import { Backoffice, customers } from "./app-sdk-backoffice"

function CustomerRecord() {
  const record = useResource(customers, 3)
  if (record.row === undefined) return null
  return <ResourceRecord resource={customers} row={record.row} className="w-full max-w-xl" />
}

export default function ResourceRecordDemo() {
  return <Backoffice path="/customers/3">{() => <CustomerRecord />}</Backoffice>
}

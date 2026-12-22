import { useLocalized, useText } from "@eskais/app-sdk/react"

import { Alert } from "@/components/ui/alert"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ResourceTable } from "@/components/ui/resource-table"

import { inviteMember, members } from "./billing/resources"
import { useQuota } from "./billing/use-quota"

export function MembersScreen() {
  const t = useText()
  const words = useLocalized(members)
  const quota = useQuota()
  return (
    <section className="flex flex-col gap-group" aria-label={words.label(2)}>
      <h1 className="text-display-sm">{words.label(2)}</h1>
      {quota?.seats.left === 0 && <Alert tone="warning">{t("usage.full")}</Alert>}
      <ResourceTable
        resource={members}
        toolbar={quota !== undefined && quota.seats.left > 0 && <ResourceActionButton action={inviteMember} />}
      />
    </section>
  )
}

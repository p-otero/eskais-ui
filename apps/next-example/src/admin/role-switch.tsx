"use client"

import { useTranslations } from "next-intl"
import { useTransition } from "react"

import { Select } from "@/components/ui/select"

import { roles, type Role } from "./permissions"
import { chooseRole } from "./role-actions"

export function RoleSwitch({ role }: { role: Role }) {
  const t = useTranslations("app.roles")
  const [, startTransition] = useTransition()
  return (
    <Select<Role>
      aria-label={t("label")}
      size="sm"
      value={role}
      options={roles.map((entry) => ({ value: entry, label: t(entry) }))}
      onValueChange={(next) => {
        if (next !== null) startTransition(() => chooseRole(next))
      }}
    />
  )
}

"use client"

import { DataLayer } from "@eskais/app-sdk/react"
import { useTranslations } from "next-intl"

import { NavLocale } from "@/components/ui/nav-locale"
import { NavSignIn } from "@/components/ui/nav-sign-in"

import { account } from "./account"
import { errors } from "./errors"

export function SignInScreen({ next }: { next: string }) {
  const app = useTranslations("app.signIn")
  return (
    <DataLayer errors={errors}>
      <NavSignIn
        session={account}
        next={next}
        logo={<span className="text-title-sm">Backoffice</span>}
        description={app("description")}
        footer={<NavLocale />}
      />
    </DataLayer>
  )
}
